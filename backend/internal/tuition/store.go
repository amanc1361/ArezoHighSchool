package tuition

import (
	"arezo/internal/access"
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	Invalid  = errors.New("مبلغ، تاریخ اقساط و اطلاعات سند را بررسی کنید.")
	Conflict = errors.New("صورتحساب تغییر کرده است. پیش از ثبت، آن را بازخوانی کنید.")
	Excess   = errors.New("مبلغ دریافت از ماندهٔ شهریه بیشتر است.")
	uuid     = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
)

const maxAmount int64 = 9_000_000_000_000_000

type Store struct{ DB *sql.DB }
type Installment struct {
	Due    string `json:"due"`
	Amount int64  `json:"amount"`
}
type Command struct {
	RequestID    string        `json:"requestId"`
	Enrollment   string        `json:"enrollment"`
	Revision     int           `json:"revision"`
	Action       string        `json:"action"`
	Amount       int64         `json:"amount"`
	Discount     int64         `json:"discount"`
	Installments []Installment `json:"installments"`
	Method       string        `json:"method"`
	Reference    string        `json:"reference"`
	Original     string        `json:"original"`
	Reason       string        `json:"reason"`
}

func money(n int64) bool { return n > 0 && n <= maxAmount && n%10 == 0 }
func (p Command) valid() bool {
	if !uuid.MatchString(p.RequestID) || !uuid.MatchString(p.Enrollment) || p.Revision < 0 {
		return false
	}
	switch p.Action {
	case "issue":
		if p.Revision != 0 || !money(p.Amount) || p.Discount < 0 || p.Discount >= p.Amount || p.Discount%10 != 0 || len(p.Installments) == 0 || len(p.Installments) > 36 || p.Method != "" || p.Reference != "" || p.Reason != "" || p.Original != "" {
			return false
		}
		rest := p.Amount - p.Discount
		previous := ""
		for _, part := range p.Installments {
			due, err := time.Parse(time.DateOnly, part.Due)
			if err != nil || due.Year() < 1922 || due.Year() > 2221 || part.Due <= previous || !money(part.Amount) || part.Amount > rest {
				return false
			}
			previous = part.Due
			rest -= part.Amount
		}
		return rest == 0
	case "pay":
		return p.Revision > 0 && money(p.Amount) && p.Discount == 0 && len(p.Installments) == 0 && p.Reason == "" && p.Original == "" &&
			(p.Method == "cash" || p.Method == "pos" || p.Method == "transfer") && utf8.RuneCountInString(p.Reference) <= 100
	case "reverse":
		n, err := strconv.ParseInt(p.Original, 10, 64)
		return err == nil && n > 0 && p.Revision > 0 && p.Amount == 0 && p.Discount == 0 && p.Method == "" && p.Reference == "" && len(p.Installments) == 0 && utf8.RuneCountInString(p.Reason) >= 3 && utf8.RuneCountInString(p.Reason) <= 500
	}
	return false
}

func (s Store) Save(ctx context.Context, h []byte, c string, p Command) (string, error) {
	p.Reason = strings.TrimSpace(p.Reason)
	p.Reference = strings.TrimSpace(p.Reference)
	if !p.valid() {
		return "", Invalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	actor, err := access.Require(ctx, tx, h, c, "finance.view")
	if err != nil {
		return "", err
	}
	permission := map[string]string{"issue": "tuition.manage", "pay": "payments.record", "reverse": "payments.correct"}[p.Action]
	if _, err = access.Require(ctx, tx, h, c, permission); err != nil {
		return "", err
	}

	// Lock replay keys independently of the enrollment to reject cross-account reuse.
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "tuition:"+c+":"+p.RequestID); err != nil {
		return "", err
	}
	payload, err := json.Marshal(p)
	if err != nil {
		return "", err
	}
	fingerprint := sha256.Sum256(payload)
	var prior []byte
	var number string
	err = tx.QueryRowContext(ctx, "SELECT number::text,fingerprint FROM tuition_documents WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, actor.ID, p.RequestID).Scan(&number, &prior)
	if err == nil {
		if !bytes.Equal(prior, fingerprint[:]) {
			return "", Conflict
		}
		return number, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}

	var student int64
	var archived bool
	err = tx.QueryRowContext(ctx, "SELECT account_id,deleted_at IS NOT NULL FROM student_enrollments WHERE center=$1 AND id=$2 FOR UPDATE", c, p.Enrollment).Scan(&student, &archived)
	if errors.Is(err, sql.ErrNoRows) {
		return "", access.Denied
	}
	if err != nil {
		return "", err
	}
	if archived && p.Action != "reverse" {
		return "", Conflict
	}
	var revision int
	err = tx.QueryRowContext(ctx, "SELECT coalesce(max(revision),0) FROM tuition_documents WHERE center=$1 AND enrollment_id=$2", c, p.Enrollment).Scan(&revision)
	if err != nil {
		return "", err
	}
	if revision != p.Revision {
		return "", Conflict
	}

	if p.Action == "reverse" {
		err = tx.QueryRowContext(ctx, `SELECT amount FROM tuition_documents d WHERE d.center=$1 AND d.enrollment_id=$2 AND d.number=$3 AND d.action='pay'
   AND NOT EXISTS(SELECT FROM tuition_documents r WHERE r.center=d.center AND r.enrollment_id=d.enrollment_id AND r.original=d.number)`, c, p.Enrollment, p.Original).Scan(&p.Amount)
		if errors.Is(err, sql.ErrNoRows) {
			return "", Conflict
		}
		if err != nil {
			return "", err
		}
	}
	err = tx.QueryRowContext(ctx, `INSERT INTO tuition_documents(center,enrollment_id,revision,action,amount,discount,method,reference,original,reason,actor_id,request_id,fingerprint)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,'')::bigint,$10,$11,$12,$13) RETURNING number::text`,
		c, p.Enrollment, revision+1, p.Action, p.Amount, p.Discount, p.Method, p.Reference, p.Original, p.Reason, actor.ID, p.RequestID, fingerprint[:]).Scan(&number)
	if err != nil {
		return "", err
	}
	switch p.Action {
	case "issue":
		for i, part := range p.Installments {
			if _, err = tx.ExecContext(ctx, "INSERT INTO tuition_installments(center,enrollment_id,position,due,amount) VALUES($1,$2,$3,$4,$5)", c, p.Enrollment, i+1, part.Due, part.Amount); err != nil {
				return "", err
			}
		}
	case "pay":
		// Only the open part of each installment contributes to the running balance.
		var applied int64
		err = tx.QueryRowContext(ctx, `WITH available AS (
    SELECT position,remaining,coalesce(sum(remaining) OVER (ORDER BY position ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS preceding_total
    FROM tuition_balances WHERE center=$1 AND enrollment_id=$2 AND remaining>0
   ), applied AS (
    INSERT INTO tuition_allocations(center,enrollment_id,number,position,amount)
    SELECT $1,$2,$3,position,least(remaining,$4::bigint-preceding_total) FROM available WHERE preceding_total<$4
    RETURNING amount
   ) SELECT coalesce(sum(amount),0) FROM applied`, c, p.Enrollment, number, p.Amount).Scan(&applied)
		if err != nil {
			return "", err
		}
		if applied != p.Amount {
			return "", Excess
		}
	case "reverse":
		_, err = tx.ExecContext(ctx, `INSERT INTO tuition_allocations(center,enrollment_id,number,position,amount)
  SELECT center,enrollment_id,$3,position,-amount FROM tuition_allocations WHERE center=$1 AND enrollment_id=$2 AND number=$4`, c, p.Enrollment, number, p.Original)
		if err != nil {
			return "", err
		}
	}
	kind := map[string]string{"issue": "tuition.issued", "pay": "tuition.paid", "reverse": "tuition.reversed"}[p.Action]
	if _, err = tx.ExecContext(ctx, "SELECT notification_capture($1,$2,$3,$4,$5)", c, kind, number, p.Enrollment, student); err != nil {
		return "", err
	}
	return number, tx.Commit()
}
