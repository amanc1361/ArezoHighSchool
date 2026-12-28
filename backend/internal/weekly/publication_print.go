package weekly

import (
	"context"
	"database/sql"
	"encoding/json"
)

// PrintSession adds stable resource identities, including the students
// enrolled in the session, so a per-student schedule can be printed.
// Access stays gated by publicationReader: only publication readers
// (never students themselves) receive this document.
type PrintSession struct {
	PublishedSession
	ClassID       string   `json:"classId"`
	InstructorIDs []string `json:"instructorIds"`
	StudentIDs    []string `json:"studentIds"`
}

// PrintStudent is one student appearing in the printed publication.
type PrintStudent struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type PrintDocument struct {
	Publication Publication    `json:"publication"`
	Sessions    []PrintSession `json:"sessions"`
	Students    []PrintStudent `json:"students"`
}

func (s PublicationService) Print(ctx context.Context, h []byte, c, id string) (PrintDocument, error) {
	if !uuid.MatchString(id) {
		return PrintDocument{}, Invalid
	}
	return s.Repository.Print(ctx, h, c, id)
}
func (s Postgres) Print(ctx context.Context, h []byte, c, id string) (PrintDocument, error) {
	out := PrintDocument{Sessions: []PrintSession{}, Students: []PrintStudent{}}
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
		if v.InstructorIDs == nil {
			v.InstructorIDs = []string{}
		}
		v.StudentIDs = []string{}
		out.Sessions = append(out.Sessions, v)
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	rows.Close()
	// Student rosters for this publication only, names from accounts.
	studentRows, e := tx.QueryContext(ctx, `SELECT p.session_id::text,p.account_id::text,a.display_name FROM calendar_published_students p JOIN calendar_published_sessions s ON s.center=p.center AND s.id=p.session_id JOIN accounts a ON a.id=p.account_id WHERE p.center=$1 AND s.publication_id::text=$2 ORDER BY a.display_name,p.account_id`, c, id)
	if e != nil {
		return out, e
	}
	defer studentRows.Close()
	bySession := map[string]int{}
	for i := range out.Sessions {
		bySession[out.Sessions[i].ID] = i
	}
	seen := map[string]bool{}
	for studentRows.Next() {
		var sessionID, accountID, name string
		if e = studentRows.Scan(&sessionID, &accountID, &name); e != nil {
			return out, e
		}
		if i, ok := bySession[sessionID]; ok {
			out.Sessions[i].StudentIDs = append(out.Sessions[i].StudentIDs, accountID)
		}
		if !seen[accountID] {
			seen[accountID] = true
			out.Students = append(out.Students, PrintStudent{ID: accountID, Name: name})
		}
	}
	return out, studentRows.Err()
}
