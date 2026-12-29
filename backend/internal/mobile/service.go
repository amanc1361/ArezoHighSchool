// Package mobile handles verified phone ownership and account credential changes.
package mobile

import (
	"arezo/internal/authlimit"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"github.com/lib/pq"
	"math/big"
	"regexp"
	"strings"
	"time"
)

// One-time-code rate limits, on top of the per-mobile request cap and
// cooldown already enforced in Request (5 codes/hour, 60s apart) and the
// per-code attempt cap in Confirm (5 tries):
//   - code requests per IP: 20/hour (SMS-bombing / enumeration guard,
//     generous enough for a shared school address);
//   - failed confirmations per mobile and per account: 5 in 15 minutes
//     locks code confirmation and new requests for that mobile/account
//     for 15 minutes, so requesting a fresh code cannot reset the guess
//     budget;
//   - failed confirmations per IP: 20 in 15 minutes locks that IP.
const (
	otpIPRequestLimit  = 21 // Hit counts the rejected request too: 20 allowed
	otpIPRequestWindow = time.Hour
	otpFailLimit       = 5
	otpIPFailLimit     = 20
	otpFailWindow      = 15 * time.Minute
	otpLock            = 15 * time.Minute
	otpMobileScope     = "otp-mobile"
	otpAccountScope    = "otp-account"
	otpIPScope         = "otp-ip"
	otpIPRequestScope  = "otp-ip-request"
	loginAccountScope  = "login-account"
)

func otpBuckets(phone string, account sql.NullInt64, ip string) []authlimit.Bucket {
	buckets := []authlimit.Bucket{{Scope: otpMobileScope, Key: phone}}
	if account.Valid {
		buckets = append(buckets, authlimit.Bucket{Scope: otpAccountScope, Key: fmt.Sprintf("acct:%d", account.Int64)})
	}
	if ip != "" {
		buckets = append(buckets, authlimit.Bucket{Scope: otpIPScope, Key: ip})
	}
	return buckets
}

var Invalid = errors.New("invalid input")
var Denied = errors.New("invalid or expired challenge")
var Limited = errors.New("rate limited")
var Unavailable = errors.New("sms unavailable")
var Conflict = errors.New("account conflict")
var phonePattern = regexp.MustCompile("^09[0-9]{9}$")
var usernamePattern = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,39}$")

func Digits(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r >= '۰' && r <= '۹':
			return '0' + r - '۰'
		case r >= '٠' && r <= '٩':
			return '0' + r - '٠'
		}
		return r
	}, s)
}
func Phone(s string) string {
	s = strings.NewReplacer(" ", "", "-", "", "(", "", ")", "").Replace(Digits(strings.TrimSpace(s)))
	for _, p := range []string{"+98", "0098", "98"} {
		if strings.HasPrefix(s, p) {
			s = "0" + s[len(p):]
			break
		}
	}
	if !phonePattern.MatchString(s) {
		return ""
	}
	return s
}

type Service struct {
	DB    *sql.DB
	key   []byte
	box   cipher.AEAD
	admin string
	Local bool
}

func New(db *sql.DB, encoded, admin string, local bool) (*Service, error) {
	key, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(key) != 32 {
		return nil, errors.New("SMS_MASTER_KEY must be 32 base64-encoded bytes")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	box, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Service{db, key, box, admin, local}, nil
}
func (s *Service) seal(value string) ([]byte, error) {
	nonce := make([]byte, s.box.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return s.box.Seal(nonce, nonce, []byte(value), nil), nil
}
func (s *Service) open(value []byte) (string, error) {
	n := s.box.NonceSize()
	if len(value) < n {
		return "", Unavailable
	}
	b, err := s.box.Open(nil, value[:n], value[n:], nil)
	return string(b), err
}
func (s *Service) hash(id, code string) []byte {
	m := hmac.New(sha256.New, s.key)
	fmt.Fprintf(m, "arezo-otp:%s:%s", id, code)
	return m.Sum(nil)
}

type Request struct {
	Mobile  string `json:"mobile"`
	Center  string `json:"center"`
	Purpose string `json:"purpose"`
}
type Confirm struct {
	ID       string `json:"id"`
	Code     string `json:"code"`
	Username string `json:"username"`
	Password string `json:"password"`
	Name     string `json:"name"`
}

func sessionHash(token string) []byte { h := sha256.Sum256([]byte(token)); return h[:] }
func sessionAccount(ctx context.Context, tx *sql.Tx, center, token string) (int64, error) {
	var id int64
	err := tx.QueryRowContext(ctx, `SELECT s.account_id FROM sessions s JOIN memberships m USING(account_id,center) WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.deleted_at IS NULL AND m.active`, sessionHash(token), center).Scan(&id)
	return id, err
}

// Request issues a one-time code. ip is the client address used for rate
// limiting; it may be empty for internal callers, which skips only the IP
// buckets.
func (s *Service) Request(ctx context.Context, r Request, token, ip string) (string, error) {
	phone := Phone(r.Mobile)
	if phone == "" || r.Center == "" || (r.Purpose != "register" && r.Purpose != "reset" && r.Purpose != "link" && r.Purpose != "activate") {
		return "", Invalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "otp."+phone); err != nil {
		return "", err
	}
	var provider string
	var revision int64
	var id string
	if err = tx.QueryRowContext(ctx, "SELECT provider,otp_revision,gen_random_uuid()::text FROM sms_settings WHERE EXISTS(SELECT FROM centers WHERE slug=$1)", r.Center).Scan(&provider, &revision, &id); err == sql.ErrNoRows {
		return "", Invalid
	} else if err != nil {
		return "", err
	}
	if provider == "off" || provider == "local" && !s.Local {
		return "", Unavailable
	}
	var count int
	var recent bool
	if err = tx.QueryRowContext(ctx, "SELECT count(*),coalesce(bool_or(issued>now()-interval '60 seconds'),false) FROM otp_requests WHERE mobile=$1 AND issued>now()-interval '1 hour'", phone).Scan(&count, &recent); err != nil {
		return "", err
	}
	if count >= 5 || recent {
		return "", Limited
	}
	// A mobile locked by failed confirmations cannot request a fresh code
	// to reset its guess budget, and one IP cannot fan out code requests
	// across many mobiles.
	if wait, err := authlimit.Check(ctx, tx, authlimit.Bucket{Scope: otpMobileScope, Key: phone}); err != nil {
		return "", err
	} else if wait > 0 {
		return "", Limited
	}
	if ip != "" {
		wait, err := authlimit.Hit(ctx, tx, authlimit.Rule{
			Bucket: authlimit.Bucket{Scope: otpIPRequestScope, Key: ip},
			Limit:  otpIPRequestLimit, Window: otpIPRequestWindow, Lock: otpIPRequestWindow})
		if err != nil {
			return "", err
		}
		if wait > 0 {
			// Persist the counted request before rejecting it.
			if err = tx.Commit(); err != nil {
				return "", err
			}
			return "", Limited
		}
	}
	var account sql.NullInt64
	eligible := true
	switch r.Purpose {
	case "reset":
		err = tx.QueryRowContext(ctx, "SELECT a.id FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.mobile=$1 AND m.center=$2 AND m.deleted_at IS NULL AND m.active", phone, r.Center).Scan(&account)
		if err == sql.ErrNoRows {
			eligible = false
		} else if err != nil {
			return "", err
		}
	case "link":
		aid, e := sessionAccount(ctx, tx, r.Center, token)
		if e == sql.ErrNoRows {
			return "", Denied
		}
		if e != nil {
			return "", e
		}
		account = sql.NullInt64{Int64: aid, Valid: true}
		var available bool
		if err = tx.QueryRowContext(ctx, "SELECT mobile IS NULL AND NOT EXISTS(SELECT FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE (a.mobile=$2 OR m.username=$2) AND m.center=$3) FROM accounts WHERE id=$1", aid, phone, r.Center).Scan(&available); err != nil {
			return "", err
		}
		eligible = available
	case "activate":
		err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM mobile_invitations WHERE deleted_at IS NULL AND mobile=$1 AND center=$2 AND expires>now())", phone, r.Center).Scan(&eligible)
		if err != nil {
			return "", err
		}
	case "register":
		if err = tx.QueryRowContext(ctx, "SELECT NOT EXISTS(SELECT FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE (a.mobile=$1 OR m.username=$1) AND m.center=$2) AND NOT EXISTS(SELECT FROM mobile_invitations WHERE deleted_at IS NULL AND (mobile=$1 OR username=$1) AND center=$2 AND expires>now())", phone, r.Center).Scan(&eligible); err != nil {
			return "", err
		}
	}
	number, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", err
	}
	code := fmt.Sprintf("%06d", number)
	if _, err = tx.ExecContext(ctx, "UPDATE otp_requests SET used=true WHERE mobile=$1 AND purpose=$2 AND center=$3 AND NOT used", phone, r.Purpose, r.Center); err != nil {
		return "", err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO otp_requests(id,mobile,center,purpose,account_id,code_hash,expires,used) VALUES($1,$2,$3,$4,$5,$6,now()+interval '5 minutes',$7)", id, phone, r.Center, r.Purpose, account, s.hash(id, code), !eligible); err != nil {
		return "", err
	}
	if eligible {
		payload, e := s.seal(code)
		if e != nil {
			return "", e
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO sms_queue(request_id,payload,provider,settings_revision) VALUES($1,$2,$3,$4)", id, payload, provider, revision); err != nil {
			return "", err
		}
	}
	return id, tx.Commit()
}
func (s *Service) Confirm(ctx context.Context, p Confirm, token, ip string) error {
	p.Code = Digits(p.Code)
	if len(p.Code) != 6 || len(p.ID) != 36 {
		return Invalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var phone, purpose, center string
	var account sql.NullInt64
	var hash []byte
	var attempts int
	err = tx.QueryRowContext(ctx, "SELECT mobile,purpose,center,account_id,code_hash,attempts FROM otp_requests WHERE id::text=$1 AND NOT used AND expires>now() FOR UPDATE", p.ID).Scan(&phone, &purpose, &center, &account, &hash, &attempts)
	if err == sql.ErrNoRows {
		return Denied
	}
	if err != nil {
		return err
	}
	// Temporary lockout from earlier failed confirmations (per mobile,
	// per account, per IP). Locked attempts do not consume the code's
	// attempt budget and do not extend the lock.
	if wait, err := authlimit.Check(ctx, tx, otpBuckets(phone, account, ip)...); err != nil {
		return err
	} else if wait > 0 {
		return Limited
	}
	if attempts >= 5 {
		return Denied
	}
	if !hmac.Equal(hash, s.hash(p.ID, p.Code)) {
		if _, err = tx.ExecContext(ctx, "UPDATE otp_requests SET attempts=attempts+1 WHERE id=$1", p.ID); err != nil {
			return err
		}
		rules := []authlimit.Rule{
			{Bucket: authlimit.Bucket{Scope: otpMobileScope, Key: phone}, Limit: otpFailLimit, Window: otpFailWindow, Lock: otpLock},
		}
		if account.Valid {
			rules = append(rules, authlimit.Rule{Bucket: authlimit.Bucket{Scope: otpAccountScope, Key: fmt.Sprintf("acct:%d", account.Int64)}, Limit: otpFailLimit, Window: otpFailWindow, Lock: otpLock})
		}
		if ip != "" {
			rules = append(rules, authlimit.Rule{Bucket: authlimit.Bucket{Scope: otpIPScope, Key: ip}, Limit: otpIPFailLimit, Window: otpFailWindow, Lock: otpLock})
		}
		wait, err := authlimit.Hit(ctx, tx, rules...)
		if err != nil {
			return err
		}
		if err = tx.Commit(); err != nil {
			return err
		}
		if wait > 0 {
			return Limited
		}
		return Denied
	}
	if purpose != "activate" && purpose != "link" && (len([]rune(p.Password)) < 8 || len(p.Password) > 72) {
		return Invalid
	}
	switch purpose {
	case "activate":
		var aid int64
		var role string
		if err = tx.QueryRowContext(ctx, "SELECT role FROM mobile_invitations WHERE deleted_at IS NULL AND center=$1 AND mobile=$2 AND expires>now() FOR UPDATE", center, phone).Scan(&role); err == sql.ErrNoRows {
			return Denied
		} else if err != nil {
			return err
		}
		err = tx.QueryRowContext(ctx, `WITH invitation AS (DELETE FROM mobile_invitations WHERE deleted_at IS NULL AND center=$1 AND mobile=$2 AND expires>now() RETURNING *) INSERT INTO accounts(center,mobile,username,display_name,password_hash) SELECT center,mobile,username,display_name,password_hash FROM invitation RETURNING id`, center, phone).Scan(&aid)
		if err == nil {
			_, err = tx.ExecContext(ctx, "INSERT INTO memberships(account_id,center,role) VALUES($1,$2,$3)", aid, center, role)
		}
	case "register":
		p.Username = strings.TrimSpace(p.Username)
		p.Name = strings.TrimSpace(p.Name)
		if !usernamePattern.MatchString(p.Username) || p.Name == "" || len([]rune(p.Name)) > 120 {
			return Invalid
		}
		var aid int64
		err = tx.QueryRowContext(ctx, "INSERT INTO accounts(center,username,display_name,mobile,password_hash) SELECT $5,$1,$2,$3,crypt($4,gen_salt('bf',12)) WHERE NOT EXISTS(SELECT FROM mobile_invitations WHERE center=$5 AND deleted_at IS NULL AND (mobile IN ($1,$3) OR username IN ($1,$3)) AND expires>now()) AND NOT EXISTS(SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.center=$5 AND (m.username IN ($1,$3) OR a.mobile IN ($1,$3))) AND NOT EXISTS(SELECT FROM academy_login_aliases WHERE center=$5 AND alias=$1) RETURNING id", p.Username, p.Name, phone, p.Password, center).Scan(&aid)
		if err == nil {
			_, err = tx.ExecContext(ctx, "INSERT INTO memberships(account_id,center,role) VALUES($1,$2,'student')", aid, center)
		}
	case "reset":
		var aid int64
		err = tx.QueryRowContext(ctx, "UPDATE accounts a SET password_hash=crypt($1,gen_salt('bf',12)) WHERE id=$2 AND mobile=$3 AND EXISTS(SELECT FROM memberships WHERE account_id=a.id AND center=$4 AND active) RETURNING id", p.Password, account, phone, center).Scan(&aid)
		if err == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE account_id=$1", aid)
		}
	case "link":
		aid, e := sessionAccount(ctx, tx, center, token)
		if e != nil || aid != account.Int64 {
			return Denied
		}
		err = tx.QueryRowContext(ctx, "UPDATE accounts SET mobile=$1 WHERE id=$2 AND mobile IS NULL RETURNING id", phone, aid).Scan(&aid)
	}
	var pg *pq.Error
	if errors.As(err, &pg) && pg.Code == "23505" {
		return Conflict
	}
	if err == sql.ErrNoRows {
		return Denied
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE otp_requests SET used=true WHERE id=$1", p.ID); err != nil {
		return err
	}
	// A correct code clears the mobile/account failure counters (the IP
	// counter stays), and a password reset by code also lifts any login
	// lockout on the account.
	buckets := []authlimit.Bucket{{Scope: otpMobileScope, Key: phone}}
	if account.Valid {
		buckets = append(buckets,
			authlimit.Bucket{Scope: otpAccountScope, Key: fmt.Sprintf("acct:%d", account.Int64)},
			authlimit.Bucket{Scope: loginAccountScope, Key: fmt.Sprintf("acct:%d", account.Int64)})
	}
	if err = authlimit.Reset(ctx, tx, buckets...); err != nil {
		return err
	}
	return tx.Commit()
}

type Invitation struct {
	Role     string `json:"role"`
	Center   string `json:"center"`
	Mobile   string `json:"mobile"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Service) Invite(ctx context.Context, token string, p Invitation) error {
	if p.Role == "" {
		p.Role = "student"
	}
	p.Mobile = Phone(p.Mobile)
	p.Name = strings.TrimSpace(p.Name)
	p.Username = strings.TrimSpace(p.Username)
	if p.Mobile == "" || p.Name == "" || len([]rune(p.Name)) > 120 || !usernamePattern.MatchString(p.Username) || len([]rune(p.Password)) < 8 || len(p.Password) > 72 {
		return Invalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var actor string
	err = tx.QueryRowContext(ctx, `SELECT a.username FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id WHERE s.center=$1 AND s.token_hash=$2 AND s.expires_at>now() AND m.deleted_at IS NULL AND m.active AND EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code='members.invite') FOR SHARE OF m`, p.Center, sessionHash(token)).Scan(&actor)
	if err == sql.ErrNoRows {
		return Denied
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM mobile_invitations WHERE center=$3 AND (expires<=now() OR deleted_at IS NOT NULL) AND (username=$1 OR mobile=$2)", p.Username, p.Mobile, p.Center)
	if err != nil {
		return err
	}
	var validRole bool
	if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM roles WHERE deleted_at IS NULL AND code=$1 AND (center IS NULL OR center=$2))", p.Role, p.Center).Scan(&validRole); err != nil {
		return err
	}
	if !validRole {
		return Invalid
	}
	// Inviting an admin or a member with full permissions is main-admin
	// (role 'admin') only; a delegated members.invite holder cannot invite
	// anyone above their own level.
	var canAssign bool
	if err = tx.QueryRowContext(ctx, `SELECT m.role='admin' OR ($3<>'admin'
	 AND NOT EXISTS(SELECT FROM role_permissions rp WHERE rp.role=$3 AND NOT EXISTS(SELECT FROM effective_permissions ep WHERE ep.center=m.center AND ep.account_id=m.account_id AND ep.code=rp.permission))
	 AND EXISTS(SELECT FROM permissions perm WHERE perm.scope<>'system' AND NOT EXISTS(SELECT FROM role_permissions rp WHERE rp.role=$3 AND rp.permission=perm.code)))
	 FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE a.username=$1 AND m.center=$2`, actor, p.Center, p.Role).Scan(&canAssign); err != nil {
		return err
	}
	if !canAssign {
		return Denied
	}
	var created string
	err = tx.QueryRowContext(ctx, `INSERT INTO mobile_invitations(mobile,center,username,display_name,password_hash,issued_by,role) SELECT $1,$2,$3,$4,crypt($5,gen_salt('bf',12)),$6,$7 WHERE NOT EXISTS(SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.center=$2 AND (a.mobile IN ($1,$3) OR m.username IN ($1,$3))) AND NOT EXISTS(SELECT FROM academy_login_aliases WHERE center=$2 AND alias=$3) ON CONFLICT DO NOTHING RETURNING username`, p.Mobile, p.Center, p.Username, p.Name, p.Password, actor, p.Role).Scan(&created)
	if err == sql.ErrNoRows {
		return Conflict
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}
