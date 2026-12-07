package weekly

import (
	"context"
	"database/sql"
	"encoding/json"
)

// PrintSession adds stable resource identities without exposing student rosters.
type PrintSession struct {
	PublishedSession
	ClassID       string   `json:"classId"`
	InstructorIDs []string `json:"instructorIds"`
}
type PrintDocument struct {
	Publication Publication    `json:"publication"`
	Sessions    []PrintSession `json:"sessions"`
}

func (s PublicationService) Print(ctx context.Context, h []byte, c, id string) (PrintDocument, error) {
	if !uuid.MatchString(id) {
		return PrintDocument{}, Invalid
	}
	return s.Repository.Print(ctx, h, c, id)
}
func (s Postgres) Print(ctx context.Context, h []byte, c, id string) (PrintDocument, error) {
	out := PrintDocument{Sessions: []PrintSession{}}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = publicationReader(ctx, tx, h, c); e != nil {
		return out, e
	}
	out.Publication, e = publicationByID(ctx, tx, c, id)
	if e != nil {
		return out, e
	}
	var rawPlan []byte
	if e = tx.QueryRowContext(ctx, "SELECT plan_snapshot FROM calendar_publications WHERE center=$1 AND id::text=$2", c, id).Scan(&rawPlan); e != nil {
		return out, e
	}
	var plan Record
	if e = json.Unmarshal(rawPlan, &plan); e != nil {
		return out, e
	}
	teachers := map[string][]string{}
	for _, entry := range plan.Entries {
		teachers[entry.ID] = entry.InstructorIDs
	}
	rows, e := tx.QueryContext(ctx, `SELECT `+publishedColumns+`,s.class_id FROM calendar_published_sessions s WHERE s.center=$1 AND s.publication_id::text=$2 ORDER BY s.session_date,s.start_minute,s.id`, c, id)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v PrintSession
		var snapshot []byte
		if e = rows.Scan(&v.ID, &v.PublicationID, &v.Date, &v.StartMinute, &v.EndMinute, &v.TeachingMinutes, &v.State, &snapshot, &v.ChangeKind, &v.ClassID); e != nil {
			return out, e
		}
		if e = json.Unmarshal(snapshot, &v.Snapshot); e != nil {
			return out, e
		}
		v.InstructorIDs = teachers[v.Snapshot.EntryID]
		out.Sessions = append(out.Sessions, v)
	}
	return out, rows.Err()
}
