package questions

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type ReferenceData struct {
	Title   string `json:"title"`
	Text    string `json:"text"`
	ImageID string `json:"imageId"`
	Alt     string `json:"alt"`
	Source  string `json:"source"`
}
type SharedReference struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
	ReferenceData
}
type ReferenceRecord struct {
	SharedReference
	Author    string `json:"author"`
	Detail    string `json:"detail"`
	CanEdit   bool   `json:"canEdit"`
	CreatedAt string `json:"createdAt"`
	Active    bool   `json:"active"`
}
type ReferenceCommand struct {
	RequestID       string        `json:"requestId"`
	ExpectedVersion int           `json:"expectedVersion"`
	Value           ReferenceData `json:"value"`
}
type ReferencePage struct {
	Items    []ReferenceRecord `json:"items"`
	Total    int               `json:"total"`
	Page     int               `json:"page"`
	PageSize int               `json:"pageSize"`
}

func (s Service) SaveReference(ctx context.Context, h []byte, c, id string, in ReferenceCommand) (ReferenceRecord, error) {
	if !validReference(id, in) {
		return ReferenceRecord{}, Invalid
	}
	return s.Repository.SaveReference(ctx, h, c, id, in)
}
func (s Service) ReadReference(ctx context.Context, h []byte, c, id string, version int) (ReferenceRecord, error) {
	if !uuid.MatchString(id) || version < 0 {
		return ReferenceRecord{}, Invalid
	}
	return s.Repository.ReadReference(ctx, h, c, id, version)
}
func (s Service) ListReferences(ctx context.Context, h []byte, c, q string, page int) (ReferencePage, error) {
	if page < 1 {
		page = 1
	}
	if page > 100000 {
		page = 100000
	}
	q = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q))
	if len(q) > 300 {
		return ReferencePage{}, Invalid
	}
	return s.Repository.ListReferences(ctx, h, c, q, page)
}
func referenceRecord(ctx context.Context, tx *sql.Tx, a access.Actor, c, id string, version int) (ReferenceRecord, error) {
	var out ReferenceRecord
	var content []byte
	var owner int64
	var at time.Time
	err := tx.QueryRowContext(ctx, `SELECT r.id,v.version,v.content,a.display_name,r.author_id,v.created_at FROM question_references r JOIN question_reference_versions v ON v.center=r.center AND v.reference_id=r.id JOIN accounts a ON a.id=r.author_id WHERE r.center=$1 AND r.id::text=$2 AND r.deleted_at IS NULL AND v.version=CASE WHEN $3=0 THEN r.current_version ELSE $3 END AND question_reference_visible(r.center,r.id,v.version,$4)`, c, id, version, a.ID).Scan(&out.ID, &out.Version, &content, &out.Author, &owner, &at)
	if errors.Is(err, sql.ErrNoRows) {
		return out, Missing
	}
	if err != nil {
		return out, err
	}
	if err = json.Unmarshal(content, &out.ReferenceData); err != nil {
		return out, err
	}
	design, err := ability(ctx, tx, a.ID, c, "questions.design")
	if err != nil {
		return out, err
	}
	out.CanEdit = owner == a.ID && design
	out.CreatedAt = at.UTC().Format(time.RFC3339)
	out.Detail = referenceDetail(out.Version, out.Author)
	out.Active = true
	return out, nil
}
func (s Postgres) ReadReference(ctx context.Context, h []byte, c, id string, version int) (ReferenceRecord, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return ReferenceRecord{}, e
	}
	defer tx.Rollback()
	a, e := author(ctx, tx, h, c)
	if e != nil {
		return ReferenceRecord{}, e
	}
	return referenceRecord(ctx, tx, a, c, id, version)
}
func (s Postgres) SaveReference(ctx context.Context, h []byte, c, id string, in ReferenceCommand) (ReferenceRecord, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return ReferenceRecord{}, e
	}
	defer tx.Rollback()
	out, e := s.SaveReferenceInTransaction(ctx, tx, h, c, id, in)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Postgres) SaveReferenceInTransaction(ctx context.Context, tx *sql.Tx, h []byte, c, id string, in ReferenceCommand) (ReferenceRecord, error) {
	if !validReference(id, in) {
		return ReferenceRecord{}, Invalid
	}

	a, e := access.Require(ctx, tx, h, c, "questions.design")
	if e != nil {
		return ReferenceRecord{}, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":"+strconv.FormatInt(a.ID, 10)+":reference:"+in.RequestID); e != nil {
		return ReferenceRecord{}, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command ReferenceCommand
	}{id, in})
	fingerprint := sha256.Sum256(raw)
	var oldID string
	var oldVersion int
	var oldHash []byte
	e = tx.QueryRowContext(ctx, "SELECT reference_id,version,fingerprint FROM question_reference_versions WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, in.RequestID).Scan(&oldID, &oldVersion, &oldHash)
	if e == nil {
		if string(oldHash) != string(fingerprint[:]) {
			return ReferenceRecord{}, Conflict
		}
		return referenceRecord(ctx, tx, a, c, oldID, oldVersion)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return ReferenceRecord{}, e
	}
	version := 1
	if id == "" {
		e = tx.QueryRowContext(ctx, "INSERT INTO question_references(center,author_id) VALUES($1,$2) RETURNING id", c, a.ID).Scan(&id)
	} else {
		var owner int64
		e = tx.QueryRowContext(ctx, "SELECT current_version,author_id FROM question_references WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL FOR UPDATE", c, id).Scan(&version, &owner)
		if errors.Is(e, sql.ErrNoRows) {
			return ReferenceRecord{}, Missing
		}
		if e != nil {
			return ReferenceRecord{}, e
		}
		if owner != a.ID {
			return ReferenceRecord{}, access.Denied
		}
		if version != in.ExpectedVersion {
			return ReferenceRecord{}, Conflict
		}
		version++
		_, e = tx.ExecContext(ctx, "UPDATE question_references SET current_version=$3,revision=revision+1 WHERE center=$1 AND id=$2", c, id, version)
	}
	if e != nil {
		return ReferenceRecord{}, e
	}
	if in.Value.ImageID != "" {
		var found bool
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM question_images WHERE center=$1 AND id::text=$2 AND owner_id=$3 AND deleted_at IS NULL FOR SHARE)", c, in.Value.ImageID, a.ID).Scan(&found)
		if e != nil {
			return ReferenceRecord{}, e
		}
		if !found {
			return ReferenceRecord{}, Invalid
		}
	}
	raw, _ = json.Marshal(in.Value)
	_, e = tx.ExecContext(ctx, `INSERT INTO question_reference_versions(center,reference_id,version,title,content,image_id,actor_id,request_id,fingerprint) VALUES($1,$2,$3,$4,$5,NULLIF($6,'')::uuid,$7,$8,$9)`, c, id, version, in.Value.Title, string(raw), in.Value.ImageID, a.ID, in.RequestID, fingerprint[:])
	if e != nil {
		return ReferenceRecord{}, e
	}
	out, e := referenceRecord(ctx, tx, a, c, id, version)
	if e != nil {
		return out, e
	}
	return out, nil
}
func (s Postgres) ListReferences(ctx context.Context, h []byte, c, q string, page int) (ReferencePage, error) {
	out := ReferencePage{Items: []ReferenceRecord{}, Page: page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := author(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	design, e := ability(ctx, tx, a.ID, c, "questions.design")
	if e != nil {
		return out, e
	}
	const from = ` FROM question_references r JOIN question_reference_versions v ON v.center=r.center AND v.reference_id=r.id AND v.version=r.current_version JOIN accounts a ON a.id=r.author_id WHERE r.center=$1 AND r.deleted_at IS NULL AND question_reference_visible(r.center,r.id,v.version,$3) AND ($2='' OR strpos(translate(v.title||' '||(v.content->>'text'),'يك','یک'),$2)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+from, c, q, a.ID).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT r.id,v.version,v.content,a.display_name,r.author_id,v.created_at"+from+" ORDER BY r.created_at DESC,r.id LIMIT 20 OFFSET $4", c, q, a.ID, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var item ReferenceRecord
		var data []byte
		var owner int64
		var at time.Time
		if e = rows.Scan(&item.ID, &item.Version, &data, &item.Author, &owner, &at); e != nil {
			return out, e
		}
		if e = json.Unmarshal(data, &item.ReferenceData); e != nil {
			return out, e
		}
		item.CanEdit = owner == a.ID && design
		item.Detail = referenceDetail(item.Version, item.Author)
		item.Active = true
		item.CreatedAt = at.UTC().Format(time.RFC3339)
		out.Items = append(out.Items, item)
	}
	return out, rows.Err()
}

// Every newly saved question resolves the requested immutable version under the
// center's bank authority. Client-provided snapshot text and image IDs are ignored.
func resolveReference(ctx context.Context, tx *sql.Tx, c string, a access.Actor, ref *SharedReference) (*SharedReference, error) {
	if ref == nil {
		return nil, nil
	}
	var locked string
	e := tx.QueryRowContext(ctx, "SELECT id::text FROM question_references WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL FOR SHARE", c, ref.ID).Scan(&locked)
	if errors.Is(e, sql.ErrNoRows) {
		return nil, Invalid
	}
	if e != nil {
		return nil, e
	}
	record, e := referenceRecord(ctx, tx, a, c, ref.ID, ref.Version)
	if errors.Is(e, Missing) {
		return nil, Invalid
	}
	if e != nil {
		return nil, e
	}
	return &record.SharedReference, nil
}

func referenceDetail(version int, author string) string {
	digits := []rune(strconv.Itoa(version))
	for i := range digits {
		digits[i] = '۰' + digits[i] - '0'
	}
	return "نسخهٔ " + string(digits) + " · " + author
}

func validReference(id string, in ReferenceCommand) bool {
	v := in.Value
	if !uuid.MatchString(in.RequestID) || strings.TrimSpace(v.Title) == "" || utf8.RuneCountInString(v.Title) > 300 || utf8.RuneCountInString(v.Text) > 20000 || utf8.RuneCountInString(v.Source) > 2000 || utf8.RuneCountInString(v.Alt) > 2000 || (strings.TrimSpace(v.Text) == "" && v.ImageID == "") || (v.ImageID != "" && (!uuid.MatchString(v.ImageID) || strings.TrimSpace(v.Alt) == "")) || (id == "" && in.ExpectedVersion != 0) || (id != "" && (!uuid.MatchString(id) || in.ExpectedVersion < 1)) {
		return false
	}
	return true
}
