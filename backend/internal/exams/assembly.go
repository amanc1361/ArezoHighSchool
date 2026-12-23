package exams

import (
	"arezo/internal/access"
	"arezo/internal/exams/assembly"
	"arezo/internal/questions"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"strconv"
)

func jsonContent(p Content) string { b, _ := json.Marshal(p); return string(b) }
func candidate(id string, version int, p questions.Content) assembly.Candidate {
	kind := string(p.Kind)
	if kind == "" {
		kind = "single_choice"
	}
	g := ""
	if p.Reference != nil {
		g = p.Reference.ID + ":" + strconv.Itoa(p.Reference.Version)
	}
	return assembly.Candidate{Selection: assembly.Selection{ID: id, Version: version}, Course: p.CourseID, Topic: p.TopicID, Skill: p.Skill, Difficulty: p.Difficulty, Kind: kind, Image: p.ImageID != "" || (p.Reference != nil && p.Reference.ImageID != ""), Points100: p.Points100, Group: g}
}
func (s Postgres) Assemble(ctx context.Context, h []byte, center string, r assembly.Request) (assembly.Result, error) {
	empty := assembly.Result{}
	if !assembly.Valid(r) {
		return empty, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return empty, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, center, "exams.design"); e != nil {
		return empty, e
	}
	bankActor, e := authorBank(ctx, tx, h, center)
	if e != nil {
		return empty, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT q.id,v.version,v.content FROM questions q JOIN question_versions v ON v.center=q.center AND v.question_id=q.id AND v.version=CASE WHEN q.author_id=$2 THEN q.current_version ELSE (SELECT max(version) FROM question_publications WHERE center=q.center AND question_id=q.id) END WHERE q.center=$1 AND q.deleted_at IS NULL AND question_version_visible(q.center,q.id,v.version,$2) AND v.course_id IS NOT NULL ORDER BY q.id LIMIT 5001`, center, bankActor.ID)
	if e != nil {
		return empty, e
	}
	pool := []assembly.Candidate{}
	for rows.Next() {
		var id string
		var v int
		var raw []byte
		if e = rows.Scan(&id, &v, &raw); e != nil {
			rows.Close()
			return empty, e
		}
		var p questions.Content
		if e = json.Unmarshal(raw, &p); e != nil {
			rows.Close()
			return empty, e
		}
		pool = append(pool, candidate(id, v, p))
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return empty, e
	}
	if len(pool) > 5000 {
		return empty, Invalid
	}
	for _, f := range r.Fixed {
		var raw []byte
		e = tx.QueryRowContext(ctx, "SELECT v.content FROM question_versions v JOIN questions q ON q.center=v.center AND q.id=v.question_id WHERE v.center=$1 AND v.question_id::text=$2 AND v.version=$3 AND v.course_id IS NOT NULL AND q.deleted_at IS NULL AND question_version_visible(q.center,q.id,v.version,$4)", center, f.ID, f.Version, bankActor.ID).Scan(&raw)
		if e == sql.ErrNoRows {
			return empty, Invalid
		}
		if e != nil {
			return empty, e
		}
		var p questions.Content
		if e = json.Unmarshal(raw, &p); e != nil {
			return empty, e
		}
		found := false
		for i := range pool {
			if pool[i].ID == f.ID {
				pool[i] = candidate(f.ID, f.Version, p)
				found = true
				break
			}
		}
		if !found {
			pool = append(pool, candidate(f.ID, f.Version, p))
		}
	}
	if r.Seed == "" {
		var seed [16]byte
		if _, e = rand.Read(seed[:]); e != nil {
			return empty, e
		}
		r.Seed = hex.EncodeToString(seed[:])
	}
	out, e := assembly.SolveContext(ctx, pool, r)
	if e != nil {
		return out, Invalid
	}
	return out, nil
}
func authorBank(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, c, "questions.view")
	if e == access.Denied {
		return access.Require(ctx, tx, h, c, "questions.design")
	}
	return a, e
}
func verifySelectionPlan(ctx context.Context, tx *sql.Tx, center string, p Content) error {
	if p.SelectionPlan == nil {
		return nil
	}
	pool := []assembly.Candidate{}
	for _, q := range p.Questions {
		var raw []byte
		if e := tx.QueryRowContext(ctx, "SELECT content FROM question_versions WHERE center=$1 AND question_id::text=$2 AND version=$3", center, q.ID, q.Version).Scan(&raw); e != nil {
			return e
		}
		var c questions.Content
		if e := json.Unmarshal(raw, &c); e != nil {
			return e
		}
		pool = append(pool, candidate(q.ID, q.Version, c))
	}
	out, e := assembly.SolveContext(ctx, pool, p.SelectionPlan.Request)
	if e != nil || !out.Feasible || len(out.Questions) != len(p.Questions) {
		return Invalid
	}
	return nil
}
func (s Service) Assemble(ctx context.Context, h []byte, c string, r assembly.Request) (assembly.Result, error) {
	repo, ok := s.Repository.(interface {
		Assemble(context.Context, []byte, string, assembly.Request) (assembly.Result, error)
	})
	if !ok {
		return assembly.Result{}, Invalid
	}
	return repo.Assemble(ctx, h, c, r)
}
func (s Service) Copy(ctx context.Context, h []byte, c, id, request string, revision int) (Preview, error) {
	p, e := s.Read(ctx, h, c, id)
	if e != nil {
		return p, e
	}
	if p.Revision != revision {
		return p, Conflict
	}
	p.Content.Title += " — نسخهٔ کپی"
	p.Content.OpensLocal = ""
	p.Content.ClosesLocal = ""
	if p.Content.Rules != nil {
		r := *p.Content.Rules
		r.Exceptions = []Exception{}
		r.ResultLocal = ""
		p.Content.Rules = &r
	}
	return s.Save(ctx, h, c, "", Command{RequestID: request, Content: p.Content})
}
