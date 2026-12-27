package education

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"arezo/internal/access"
)

type AvailabilitySubmission struct {
	ID       string        `json:"id"`
	YearID   string        `json:"yearId"`
	Revision int           `json:"revision"`
	Ranges   []WeeklyRange `json:"ranges"`
}

type AvailabilityYear struct {
	AvailabilitySubmission
	Title string `json:"title"`
}

type AvailabilityInput struct {
	YearID string        `json:"yearId"`
	Ranges []WeeklyRange `json:"ranges"`
}

func (s InstructorService) OwnAvailability(ctx context.Context, h []byte, c string) ([]AvailabilityYear, error) {
	return s.Repository.OwnAvailability(ctx, h, c)
}

func (s InstructorService) SaveOwnAvailability(ctx context.Context, h []byte, c string, cmd Command[AvailabilityInput]) (AvailabilitySubmission, error) {
	if !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 0 || !uuid.MatchString(cmd.Value.YearID) || cmd.Value.Ranges == nil || !validWeeklyRanges(cmd.Value.Ranges) {
		return AvailabilitySubmission{}, Invalid
	}
	return s.Repository.SaveOwnAvailability(ctx, h, c, cmd)
}

func ownAvailabilityActor(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	var actor access.Actor
	err := tx.QueryRowContext(ctx, `SELECT m.account_id FROM sessions s
 JOIN memberships m USING(account_id,center) JOIN roles r ON r.code=m.role
 WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now()
 AND m.active AND m.deleted_at IS NULL AND m.role='teacher' AND r.deleted_at IS NULL
 FOR SHARE OF m,r`, h, c).Scan(&actor.ID)
	if errors.Is(err, sql.ErrNoRows) {
		return actor, access.Denied
	}
	return actor, err
}

func (p Postgres) OwnAvailability(ctx context.Context, h []byte, c string) ([]AvailabilityYear, error) {
	tx, err := p.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	actor, err := ownAvailabilityActor(ctx, tx, h, c)
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT y.id,y.title,coalesce(d.id::text,''),coalesce(d.revision,0),coalesce(d.ranges,'[]')
 FROM education_years y JOIN centers c ON c.slug=y.center
 LEFT JOIN education_instructor_availability_submissions d ON d.center=y.center AND d.year_id=y.id AND d.account_id=$2
 WHERE y.center=$1 AND y.active AND y.deleted_at IS NULL
 ORDER BY ((now() AT TIME ZONE c.timezone)::date BETWEEN y.starts_on AND y.ends_on) DESC,y.starts_on DESC,y.id`, c, actor.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	years := []AvailabilityYear{}
	for rows.Next() {
		var year AvailabilityYear
		var raw []byte
		if err := rows.Scan(&year.YearID, &year.Title, &year.ID, &year.Revision, &raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &year.Ranges); err != nil {
			return nil, err
		}
		years = append(years, year)
	}
	return years, rows.Err()
}

func (p Postgres) SaveOwnAvailability(ctx context.Context, h []byte, c string, cmd Command[AvailabilityInput]) (AvailabilitySubmission, error) {
	return commandAs(ctx, p, h, c, cmd.RequestID, cmd, ownAvailabilityActor, func(tx *sql.Tx, actor access.Actor) (AvailabilitySubmission, string, int, error) {
		v := cmd.Value
		out := AvailabilitySubmission{YearID: v.YearID, Ranges: v.Ranges}
		year, err := loadYear(ctx, tx, c, v.YearID, "FOR SHARE")
		if err != nil {
			return out, "", 0, err
		}
		if !year.Active {
			return out, "", 0, Invalid
		}
		raw, _ := json.Marshal(v.Ranges)
		if cmd.ExpectedRevision == 0 {
			err = tx.QueryRowContext(ctx, `INSERT INTO education_instructor_availability_submissions(center,year_id,account_id,ranges)
 VALUES($1,$2,$3,$4) ON CONFLICT(center,year_id,account_id) DO NOTHING RETURNING id,revision`,
				c, v.YearID, actor.ID, string(raw)).Scan(&out.ID, &out.Revision)
		} else {
			err = tx.QueryRowContext(ctx, `UPDATE education_instructor_availability_submissions
 SET ranges=$4,revision=revision+1,updated_at=now()
 WHERE center=$1 AND year_id=$2 AND account_id=$3 AND revision=$5 RETURNING id,revision`,
				c, v.YearID, actor.ID, string(raw), cmd.ExpectedRevision).Scan(&out.ID, &out.Revision)
		}
		if errors.Is(err, sql.ErrNoRows) {
			err = Conflict
		}
		return out, out.ID, out.Revision, err
	})
}

func availabilitySubmission(ctx context.Context, tx *sql.Tx, c, year, user string) (*AvailabilitySubmission, error) {
	out := AvailabilitySubmission{YearID: year}
	var raw []byte
	err := tx.QueryRowContext(ctx, `SELECT d.id,d.revision,d.ranges FROM education_instructor_availability_submissions d
 JOIN accounts a ON a.id=d.account_id WHERE d.center=$1 AND d.year_id=$2 AND a.username=$3`, c, year, user).Scan(&out.ID, &out.Revision, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &out, json.Unmarshal(raw, &out.Ranges)
}
