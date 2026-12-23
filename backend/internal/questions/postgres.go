package questions

import (
	"arezo/internal/access"
	"arezo/internal/education"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"time"
)

type Postgres struct{ DB *sql.DB }

func author(ctx context.Context, tx *sql.Tx, hash []byte, center string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, hash, center, "questions.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, hash, center, "questions.design")
	}
	return a, e
}
func ability(ctx context.Context, tx *sql.Tx, actor int64, center, code string) (bool, error) {
	var yes bool
	e := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM effective_permissions WHERE account_id=$1 AND center=$2 AND code=$3)", actor, center, code).Scan(&yes)
	return yes, e
}
func read(ctx context.Context, tx *sql.Tx, a access.Actor, center, id string, version int) (Version, error) {
	var v Version
	var raw []byte
	var owner int64
	var key sql.NullInt64
	var structured []byte
	var at time.Time
	e := tx.QueryRowContext(ctx, `SELECT q.id,v.version,v.content,v.answer_key,v.structured_key,a.display_name,q.author_id,v.created_at,question_version_public(q.center,q.id,v.version),q.sharing_revision FROM questions q
 JOIN question_versions v ON v.center=q.center AND v.question_id=q.id JOIN accounts a ON a.id=q.author_id
 WHERE q.deleted_at IS NULL AND q.center=$1 AND q.id::text=$2 AND v.version=CASE WHEN $3=0 THEN CASE WHEN q.author_id=$4 THEN q.current_version ELSE (SELECT max(version) FROM question_publications WHERE center=q.center AND question_id=q.id) END ELSE $3 END AND question_version_visible(q.center,q.id,v.version,$4)`, center, id, version, a.ID).Scan(&v.ID, &v.Version, &raw, &key, &structured, &v.Author, &owner, &at, &v.IsPublic, &v.SharingRevision)
	if errors.Is(e, sql.ErrNoRows) {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	design, e := ability(ctx, tx, a.ID, center, "questions.design")
	if e != nil {
		return v, e
	}
	v.CanEdit = owner == a.ID && design
	keys, e := ability(ctx, tx, a.ID, center, "questions.keys")
	if e != nil {
		return v, e
	}
	if keys || v.CanEdit {
		if key.Valid {
			n := int(key.Int64)
			v.Key = &n
		}
		v.StructuredKey = structured
	}
	v.CreatedAt = at.UTC().Format(time.RFC3339)
	if e = json.Unmarshal(raw, &v.Content); e != nil {
		return v, e
	}
	v.VisibleVersions = []int{}
	rows, e := tx.QueryContext(ctx, "SELECT version FROM question_versions WHERE center=$1 AND question_id=$2 AND question_version_visible(center,question_id,version,$3) ORDER BY version", center, id, a.ID)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	for rows.Next() {
		var n int
		if e = rows.Scan(&n); e != nil {
			return v, e
		}
		v.VisibleVersions = append(v.VisibleVersions, n)
	}
	return v, rows.Err()
}
func (s Postgres) Read(ctx context.Context, hash []byte, center, id string, version int) (Version, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Version{}, e
	}
	defer tx.Rollback()
	a, e := author(ctx, tx, hash, center)
	if e != nil {
		return Version{}, e
	}
	return read(ctx, tx, a, center, id, version)
}
func (s Postgres) Save(ctx context.Context, hash []byte, center, id string, c Command) (Version, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Version{}, e
	}
	defer tx.Rollback()
	out, e := s.SaveInTransaction(ctx, tx, hash, center, id, c)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}

// SaveInTransaction joins an authorized import transaction; it never commits it.
func (s Postgres) SaveInTransaction(ctx context.Context, tx *sql.Tx, hash []byte, center, id string, c Command) (Version, error) {
	if !valid(c) || (id != "" && !uuid.MatchString(id)) || (id == "" && c.ExpectedVersion != 0) || (id != "" && c.ExpectedVersion < 1) {
		return Version{}, Invalid
	}
	a, e := access.Require(ctx, tx, hash, center, "questions.design")
	if e != nil {
		return Version{}, e
	}
	// The request lock makes a retry and concurrent duplicate return the same stored version.
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", center+":"+strconv.FormatInt(a.ID, 10)+":"+c.RequestID); e != nil {
		return Version{}, e
	}
	encoded, _ := json.Marshal(struct {
		ID      string
		Command Command
	}{id, c})
	fingerprint := sha256.Sum256(encoded)
	var priorID string
	var priorVersion int
	var priorHash []byte
	e = tx.QueryRowContext(ctx, "SELECT question_id,version,fingerprint FROM question_versions WHERE center=$1 AND actor_id=$2 AND request_id=$3", center, a.ID, c.RequestID).Scan(&priorID, &priorVersion, &priorHash)
	if e == nil {
		if string(priorHash) != string(fingerprint[:]) {
			return Version{}, Conflict
		}
		return read(ctx, tx, a, center, priorID, priorVersion)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return Version{}, e
	}
	projected, legacyKey, e := formatContent(c)
	if e != nil {
		return Version{}, e
	}
	c.Content = projected
	c.Content.Reference, e = resolveReference(ctx, tx, center, a, c.Content.Reference)
	if e != nil {
		return Version{}, e
	}
	// Educational labels are server snapshots of stable, center-scoped references.
	subject, topic, e := education.ResolveQuestionReference(ctx, tx, center, c.Content.CourseID, c.Content.TopicID)
	if errors.Is(e, education.Invalid) {
		return Version{}, Invalid
	}
	if e != nil {
		return Version{}, e
	}
	c.Content.Subject = subject
	c.Content.Topic = topic
	c.Content.TopicID = ""
	if c.Content.ImageID != "" {
		var exists bool
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM question_images WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND owner_id=$3 FOR SHARE)", center, c.Content.ImageID, a.ID).Scan(&exists)
		if e != nil {
			return Version{}, e
		}
		if !exists {
			return Version{}, Invalid
		}
	}
	version := 1
	if id == "" {
		e = tx.QueryRowContext(ctx, "INSERT INTO questions(center,author_id) VALUES($1,$2) RETURNING id", center, a.ID).Scan(&id)
	} else {
		var owner int64
		e = tx.QueryRowContext(ctx, "SELECT current_version,author_id FROM questions WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 FOR UPDATE", center, id).Scan(&version, &owner)
		if errors.Is(e, sql.ErrNoRows) {
			return Version{}, Missing
		}
		if e != nil {
			return Version{}, e
		}
		if owner != a.ID {
			return Version{}, access.Denied
		}
		if version != c.ExpectedVersion {
			return Version{}, Conflict
		}
		version++
		_, e = tx.ExecContext(ctx, "UPDATE questions SET current_version=$3,is_public=false,sharing_revision=sharing_revision+1 WHERE center=$1 AND id::text=$2", center, id, version)
	}
	if e != nil {
		return Version{}, e
	}
	var referenceID any
	var referenceVersion any
	if c.Content.Reference != nil {
		referenceID = c.Content.Reference.ID
		referenceVersion = c.Content.Reference.Version
	}
	raw, _ := json.Marshal(c.Content)
	_, e = tx.ExecContext(ctx, "INSERT INTO question_versions(center,question_id,version,content,answer_key,actor_id,request_id,fingerprint,course_id,topic_id,structured_key,reference_id,reference_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NULLIF($10,'')::uuid,$11,$12,$13)", center, id, version, string(raw), legacyKey, a.ID, c.RequestID, fingerprint[:], c.Content.CourseID, c.Content.TopicID, nullableJSON(c.StructuredKey), referenceID, referenceVersion)
	if e != nil {
		return Version{}, e
	}
	result, e := read(ctx, tx, a, center, id, version)
	if e != nil {
		return Version{}, e
	}
	return result, nil
}
func (s Postgres) List(ctx context.Context, hash []byte, center string, q Query) (Page, error) {
	p := Page{Items: []Item{}, Page: q.Page, PageSize: 10}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return p, e
	}
	defer tx.Rollback()
	a, e := author(ctx, tx, hash, center)
	if e != nil {
		return p, e
	}
	if q.Scope != "" && q.Scope != "mine" && q.Scope != "shared" {
		return p, Invalid
	}
	const filter = ` FROM questions q JOIN question_versions v ON v.center=q.center AND v.question_id=q.id AND v.version=CASE WHEN $6='mine' OR ($6<>'shared' AND q.author_id=$5) THEN q.current_version ELSE (SELECT max(version) FROM question_publications WHERE center=q.center AND question_id=q.id) END
 JOIN accounts a ON a.id=q.author_id WHERE q.deleted_at IS NULL AND q.center=$1 AND question_version_visible(q.center,q.id,v.version,$5) AND ($6='' OR ($6='mine' AND q.author_id=$5) OR ($6='shared' AND question_version_public(q.center,q.id,v.version))) AND (NOT $3 OR coalesce(v.content->>'kind','single_choice')='single_choice') AND ($4='' OR coalesce(v.content->>'kind','single_choice')=$4) AND ($2='' OR strpos(translate((v.content->>'prompt')||' '||(v.content->>'subject'),'يك','یک'),$2)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, center, q.Search, q.ExamCompatible, q.Kind, a.ID, q.Scope).Scan(&p.Total); e != nil {
		return p, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT q.id,v.version,v.content->>'prompt',v.content->>'subject',a.display_name,coalesce(v.content->>'imageId','')<>'',v.course_id IS NULL,coalesce(v.content->>'kind','single_choice'),question_version_public(q.center,q.id,v.version),q.author_id=$5"+filter+" ORDER BY q.created_at DESC,q.id LIMIT 10 OFFSET $7", center, q.Search, q.ExamCompatible, q.Kind, a.ID, q.Scope, (q.Page-1)*10)
	if e != nil {
		return p, e
	}
	defer rows.Close()
	for rows.Next() {
		var item Item
		if e = rows.Scan(&item.ID, &item.Version, &item.Prompt, &item.Subject, &item.Author, &item.HasImage, &item.NeedsMapping, &item.Kind, &item.IsPublic, &item.CanEdit); e != nil {
			return p, e
		}
		p.Items = append(p.Items, item)
	}
	return p, rows.Err()
}

func nullableJSON(v json.RawMessage) any {
	if len(v) == 0 {
		return nil
	}
	return string(v)
}
