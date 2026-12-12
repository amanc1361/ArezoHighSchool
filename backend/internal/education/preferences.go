package education

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

type InstructorPreferences struct {
	ID       string        `json:"id"`
	YearID   string        `json:"yearId"`
	Revision int           `json:"revision"`
	Ranges   []WeeklyRange `json:"ranges"`
}
type InstructorPreferencesInput struct {
	YearID string        `json:"yearId"`
	Ranges []WeeklyRange `json:"ranges"`
}

func ValidatePreferences(v InstructorPreferencesInput) bool {
	if !uuid.MatchString(v.YearID) || len(v.Ranges) > 70 {
		return false
	}
	days := [7][]TimeRange{}
	for _, r := range v.Ranges {
		if r.Day < 0 || r.Day > 6 {
			return false
		}
		days[r.Day] = append(days[r.Day], r.TimeRange)
	}
	for _, ranges := range days {
		if !validRanges(ranges) {
			return false
		}
	}
	return true
}
func preferences(ctx context.Context, tx *sql.Tx, c, user, year string) (InstructorPreferences, error) {
	out := InstructorPreferences{YearID: year, Ranges: []WeeklyRange{}}
	profile, e := instructor(ctx, tx, c, user, year)
	if e != nil {
		return out, e
	}
	if profile.ID == "" {
		return out, Missing
	}
	out.ID = profile.ID
	var raw []byte
	e = tx.QueryRowContext(ctx, "SELECT revision,ranges FROM education_instructor_preferences WHERE center=$1 AND instructor_id=$2", c, out.ID).Scan(&out.Revision, &raw)
	if errors.Is(e, sql.ErrNoRows) {
		return out, nil
	}
	if e != nil {
		return out, e
	}
	e = json.Unmarshal(raw, &out.Ranges)
	return out, e
}
func (p Postgres) InstructorPreferences(ctx context.Context, h []byte, c, user, year string) (InstructorPreferences, error) {
	tx, e := p.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return InstructorPreferences{}, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return InstructorPreferences{}, e
	}
	if _, e = loadYear(ctx, tx, c, year, ""); e != nil {
		return InstructorPreferences{}, e
	}
	return preferences(ctx, tx, c, user, year)
}
func (p Postgres) SaveInstructorPreferences(ctx context.Context, h []byte, c, user string, cmd Command[InstructorPreferencesInput]) (InstructorPreferences, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		Username    string
		Preferences Command[InstructorPreferencesInput]
	}{user, cmd}, func(tx *sql.Tx, a access.Actor) (InstructorPreferences, string, int, error) {
		out := InstructorPreferences{}
		y, e := loadYear(ctx, tx, c, cmd.Value.YearID, "FOR SHARE")
		if e != nil {
			return out, "", 0, e
		}
		if !y.Active {
			return out, "", 0, Invalid
		}
		if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":"+cmd.Value.YearID+":"+user); e != nil {
			return out, "", 0, e
		}
		out, e = preferences(ctx, tx, c, user, cmd.Value.YearID)
		if e != nil {
			return out, "", 0, e
		}
		var parent string
		if e = tx.QueryRowContext(ctx, "SELECT id FROM education_instructors WHERE center=$1 AND id=$2 AND deleted_at IS NULL FOR SHARE", c, out.ID).Scan(&parent); e != nil {
			return out, out.ID, 0, mapError(e)
		}
		if out.Revision != cmd.ExpectedRevision {
			return out, out.ID, 0, Conflict
		}
		ranges := cmd.Value.Ranges
		if ranges == nil {
			ranges = []WeeklyRange{}
		}
		raw, _ := json.Marshal(ranges)
		_, e = tx.ExecContext(ctx, `INSERT INTO education_instructor_preferences(center,instructor_id,ranges) VALUES($1,$2,$3) ON CONFLICT(center,instructor_id) DO UPDATE SET ranges=excluded.ranges,revision=education_instructor_preferences.revision+1,updated_at=now()`, c, out.ID, string(raw))
		if e != nil {
			return out, out.ID, 0, e
		}
		out.Revision++
		out.Ranges = ranges
		return out, out.ID, out.Revision, nil
	})
}
func (s InstructorService) Preferences(ctx context.Context, h []byte, c, user, year string) (InstructorPreferences, error) {
	if user == "" || len(user) > 200 || !uuid.MatchString(year) {
		return InstructorPreferences{}, Invalid
	}
	return s.Repository.InstructorPreferences(ctx, h, c, user, year)
}
func (s InstructorService) SavePreferences(ctx context.Context, h []byte, c, user string, cmd Command[InstructorPreferencesInput]) (InstructorPreferences, error) {
	if user == "" || len(user) > 200 || !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 0 || !ValidatePreferences(cmd.Value) {
		return InstructorPreferences{}, Invalid
	}
	return s.Repository.SaveInstructorPreferences(ctx, h, c, user, cmd)
}
