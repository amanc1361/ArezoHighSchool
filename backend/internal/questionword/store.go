package questionword

import (
	"arezo/internal/access"
	"arezo/internal/questions"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
)

func (s Store) authorized(ctx context.Context, h []byte, c string, permission string) (access.Actor, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return access.Actor{}, e
	}
	defer tx.Rollback()
	return access.Require(ctx, tx, h, c, permission)
}
func (s Store) Stage(ctx context.Context, h []byte, c, name string, data []byte) (Batch, error) {
	if _, e := s.authorized(ctx, h, c, "questions.design"); e != nil {
		return Batch{}, e
	}
	if len(data) > 8<<20 {
		return Batch{}, Invalid
	}
	ext := strings.ToLower(filepath.Ext(name))
	if ext == ".doc" {
		if s.Converter == nil {
			return Batch{}, fmt.Errorf("%w: تبدیل doc پیکربندی نشده است؛ فایل را به docx ذخیره کنید", Invalid)
		}
		var e error
		data, e = s.Converter.Convert(ctx, data)
		if e != nil {
			return Batch{}, e
		}
	} else if ext != ".docx" {
		return Batch{}, Invalid
	}
	payload, e := Parse(data)
	if e != nil {
		return Batch{}, fmt.Errorf("%w: فایل Word خوانده نشد؛ قالب تازه را دریافت و همان را پر کنید", Invalid)
	}
	images := 0
	for _, r := range payload.Rows {
		images += len(r.Image) + len(r.ReferenceImage)
	}
	if images > 24<<20 {
		return Batch{}, Invalid
	}
	return s.stagePayload(ctx, h, c, name, payload)
}

func (s Store) StageText(ctx context.Context, h []byte, c, name string, data []byte) (Batch, error) {
	if _, e := s.authorized(ctx, h, c, "questions.design"); e != nil {
		return Batch{}, e
	}
	payload, e := ParseText(data)
	if e != nil {
		return Batch{}, e
	}
	if strings.TrimSpace(name) == "" {
		name = "متن چسبانده‌شده"
	}
	return s.stagePayload(ctx, h, c, name, payload)
}

func (s Store) stagePayload(ctx context.Context, h []byte, c, name string, payload Payload) (Batch, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Batch{}, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "questions.design")
	if e != nil {
		return Batch{}, e
	}
	out := Batch{Source: filepath.Base(name), Revision: 1, State: "draft", Payload: payload, QuestionIDs: []string{}}
	if len(out.Source) > 240 {
		out.Source = out.Source[:240]
	}
	e = tx.QueryRowContext(ctx, "INSERT INTO question_word_batches(center,owner_id,source_name,payload) VALUES($1,$2,$3,$4) RETURNING id", c, a.ID, out.Source, string(jsonBytes(payload))).Scan(&out.ID)
	if e != nil {
		return Batch{}, e
	}
	return out, tx.Commit()
}
func readBatch(ctx context.Context, tx *sql.Tx, h []byte, c, id string, lock bool) (Batch, error) {
	out := Batch{QuestionIDs: []string{}}
	a, e := access.Require(ctx, tx, h, c, "questions.design")
	if e != nil {
		return out, e
	}
	suffix := ""
	if lock {
		suffix = " FOR UPDATE"
	}
	var raw, ids []byte
	e = tx.QueryRowContext(ctx, "SELECT id,revision,state,source_name,payload,confirmed_ids FROM question_word_batches WHERE center=$1 AND id::text=$2 AND owner_id=$3 AND (expires_at>now() OR state='confirmed')"+suffix, c, id, a.ID).Scan(&out.ID, &out.Revision, &out.State, &out.Source, &raw, &ids)
	if errors.Is(e, sql.ErrNoRows) {
		return out, Missing
	}
	if e != nil {
		return out, e
	}
	if e = json.Unmarshal(raw, &out.Payload); e != nil {
		return out, e
	}
	if e = json.Unmarshal(ids, &out.QuestionIDs); e != nil {
		return out, e
	}
	return out, nil
}
func (s Store) Read(ctx context.Context, h []byte, c, id string) (Batch, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Batch{}, e
	}
	defer tx.Rollback()
	return readBatch(ctx, tx, h, c, id, false)
}
func (s Store) Edit(ctx context.Context, h []byte, c, id string, in Edit) (Batch, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Batch{}, e
	}
	defer tx.Rollback()
	out, e := readBatch(ctx, tx, h, c, id, true)
	if e != nil {
		return out, e
	}
	if out.State != "draft" || out.Revision != in.ExpectedRevision {
		return out, Conflict
	}
	if len(in.Rows) != len(out.Payload.Rows) {
		return out, Invalid
	}
	for i, cmd := range in.Rows {
		cmd.RequestID = ""
		cmd.ExpectedVersion = 0
		cmd.Content.ImageID = ""
		if out.Payload.Rows[i].Reference != nil {
			cmd.Content.Reference = nil
		}
		out.Payload.Rows[i].Command = cmd
	}
	out.Payload.Acknowledged = in.Acknowledged
	out.Revision++
	_, e = tx.ExecContext(ctx, "UPDATE question_word_batches SET payload=$3,revision=$4 WHERE center=$1 AND id=$2", c, id, string(jsonBytes(out.Payload)), out.Revision)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Store) Confirm(ctx context.Context, h []byte, c, id string, revision int) (Batch, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Batch{}, e
	}
	defer tx.Rollback()
	out, e := readBatch(ctx, tx, h, c, id, true)
	if e != nil {
		return out, e
	}
	if out.State == "confirmed" {
		return out, nil
	}
	if out.State != "draft" || out.Revision != revision {
		return out, Conflict
	}
	if !out.Payload.Acknowledged || len(out.Payload.Rows) < 1 {
		return out, Invalid
	}
	bank := questions.Postgres{DB: s.DB}
	references := map[[32]byte]*questions.SharedReference{}
	uid := func() (string, error) {
		var v string
		e := tx.QueryRowContext(ctx, "SELECT gen_random_uuid()::text").Scan(&v)
		return v, e
	}
	for i, row := range out.Payload.Rows {
		cmd := row.Command
		cmd.RequestID, e = uid()
		if e != nil {
			return out, e
		}
		cmd.ExpectedVersion = 0
		if len(row.Image) > 0 {
			cmd.Content.ImageID, e = bank.UploadInTransaction(ctx, tx, h, c, row.Image)
			if e != nil {
				return out, fmt.Errorf("سؤال %d: %w", i+1, e)
			}
		}
		if row.Reference != nil {
			fingerprint := sha256.Sum256(append(jsonBytes(row.Reference), row.ReferenceImage...))
			ref := references[fingerprint]
			if ref == nil {
				value := *row.Reference
				if len(row.ReferenceImage) > 0 {
					value.ImageID, e = bank.UploadInTransaction(ctx, tx, h, c, row.ReferenceImage)
					if e != nil {
						return out, e
					}
				}
				requestID, err := uid()
				if err != nil {
					return out, err
				}
				created, err := bank.SaveReferenceInTransaction(ctx, tx, h, c, "", questions.ReferenceCommand{RequestID: requestID, Value: value})
				if err != nil {
					return out, fmt.Errorf("مرجع سؤال %d: %w", i+1, err)
				}
				ref = &created.SharedReference
				references[fingerprint] = ref
			}
			cmd.Content.Reference = ref
		}
		saved, err := bank.SaveInTransaction(ctx, tx, h, c, "", cmd)
		if err != nil {
			return out, fmt.Errorf("سؤال %d: %w", i+1, err)
		}
		out.QuestionIDs = append(out.QuestionIDs, saved.ID)
	}
	out.State = "confirmed"
	out.Revision++
	_, e = tx.ExecContext(ctx, "UPDATE question_word_batches SET state='confirmed',revision=$3,confirmed_ids=$4 WHERE center=$1 AND id=$2", c, id, out.Revision, string(jsonBytes(out.QuestionIDs)))
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Store) Cancel(ctx context.Context, h []byte, c, id string, revision int) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	out, e := readBatch(ctx, tx, h, c, id, true)
	if e != nil {
		return e
	}
	if out.State != "draft" || out.Revision != revision {
		return Conflict
	}
	_, e = tx.ExecContext(ctx, "UPDATE question_word_batches SET state='cancelled',payload='{}',revision=revision+1 WHERE center=$1 AND id=$2", c, id)
	if e != nil {
		return e
	}
	return tx.Commit()
}
func (s Store) Export(ctx context.Context, h []byte, c string, in ExportRequest) ([]byte, error) {
	if len(in.Questions) < 1 || len(in.Questions) > 100 || (in.Mode != "candidate" && in.Mode != "key" && in.Mode != "guide" && in.Mode != "author") {
		return nil, Invalid
	}
	bank := questions.Service{Repository: questions.Postgres{DB: s.DB}}
	rows := []Row{}
	for _, selected := range in.Questions {
		if selected.Version < 1 {
			return nil, Invalid
		}
		v, e := bank.Read(ctx, h, c, selected.ID, selected.Version)
		if e != nil {
			return nil, e
		}
		if in.Mode != "candidate" && v.Key == nil && len(v.StructuredKey) == 0 {
			return nil, access.Denied
		}
		r := Row{Command: questions.Command{Content: v.Content, StructuredKey: v.StructuredKey}}
		if v.Key != nil {
			r.Command.Key = *v.Key
		}
		// Candidate construction uses only the public content; no private marking data
		// is even passed to the serializer, including ZIP metadata and relationships.
		if in.Mode == "candidate" {
			r.Command.StructuredKey = nil
			r.Command.Key = 0
		}
		if in.Mode != "key" && v.Content.ImageID != "" {
			_, r.Image, e = (questions.Postgres{DB: s.DB}).LoadReference(ctx, c, v.Content.ImageID, v.ID, v.Version)
			if e != nil {
				return nil, e
			}
		}
		if in.Mode != "key" && v.Content.Reference != nil && v.Content.Reference.ImageID != "" {
			_, r.ReferenceImage, e = (questions.Postgres{DB: s.DB}).LoadReference(ctx, c, v.Content.Reference.ImageID, v.ID, v.Version)
			if e != nil {
				return nil, e
			}
		}
		rows = append(rows, r)
	}
	return Write(rows, in.Mode)
}

// Confirmed batches retain their result IDs, never their temporary document media.
func (s Store) Cleanup(ctx context.Context) error {
	_, e := s.DB.ExecContext(ctx, "UPDATE question_word_batches SET payload='{}' WHERE expires_at<=now() AND payload<>'{}'::jsonb")
	if e != nil {
		return e
	}
	_, e = s.DB.ExecContext(ctx, "DELETE FROM question_word_batches WHERE expires_at<=now() AND state<>'confirmed'")
	return e
}

func (s Store) Allow(ctx context.Context, h []byte, c, permission string) error {
	_, e := s.authorized(ctx, h, c, permission)
	return e
}
