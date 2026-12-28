// Package examschedule stores the printed exam timetable (برنامه امتحانات):
// one row per exam sitting, grouped by term (نوبت اول/دوم/شهریور).
package examschedule

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	Invalid  = errors.New("اطلاعات برنامهٔ امتحان معتبر نیست؛ نوبت، درس، کلاس، تاریخ، ساعت و مدت را بررسی کنید.")
	NotFound = errors.New("این ردیف برنامهٔ امتحانات پیدا نشد؛ فهرست را به‌روز کنید.")
	uuid     = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
)

const (
	ViewPermission   = "exams.schedule.view"
	ManagePermission = "exams.schedule.manage"
)

type Store struct{ DB *sql.DB }

// Input is one exam sitting as sent by the manager form. ExamDate is the
// Gregorian ISO date behind the Persian date field; StartMinute is minutes
// after midnight and Duration is minutes.
type Input struct {
	Term        string `json:"term"`
	Subject     string `json:"subject"`
	ClassLabel  string `json:"classLabel"`
	ExamDate    string `json:"examDate"`
	StartMinute int    `json:"startMinute"`
	Duration    int    `json:"duration"`
	Room        string `json:"room"`
	Note        string `json:"note"`
}

func (p *Input) validate() error {
	p.Term = strings.TrimSpace(p.Term)
	p.Subject = strings.TrimSpace(p.Subject)
	p.ClassLabel = strings.TrimSpace(p.ClassLabel)
	p.Room = strings.TrimSpace(p.Room)
	p.Note = strings.TrimSpace(p.Note)
	if p.Term != "first" && p.Term != "second" && p.Term != "shahrivar" {
		return Invalid
	}
	if p.Subject == "" || utf8.RuneCountInString(p.Subject) > 160 ||
		p.ClassLabel == "" || utf8.RuneCountInString(p.ClassLabel) > 160 ||
		utf8.RuneCountInString(p.Room) > 120 || utf8.RuneCountInString(p.Note) > 1000 {
		return Invalid
	}
	date, err := time.Parse(time.DateOnly, p.ExamDate)
	if err != nil || date.Year() < 1922 || date.Year() > 2221 {
		return Invalid
	}
	if p.StartMinute < 0 || p.StartMinute > 1439 || p.Duration < 1 || p.Duration > 600 ||
		p.StartMinute+p.Duration > 1440 {
		return Invalid
	}
	return nil
}

type actor struct {
	ID      int64
	Manager bool
}

// authorize accepts manage (implies view) or, for read-only callers, view.
func authorize(ctx context.Context, tx *sql.Tx, hash []byte, center string, write bool) (actor, error) {
	a, err := access.Require(ctx, tx, hash, center, ManagePermission)
	if err == nil {
		return actor{a.ID, true}, nil
	}
	if write || !errors.Is(err, access.Denied) {
		return actor{}, err
	}
	a, err = access.Require(ctx, tx, hash, center, ViewPermission)
	return actor{a.ID, false}, err
}

func (s Store) begin(ctx context.Context, hash []byte, center string, write bool) (*sql.Tx, actor, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, actor{}, err
	}
	a, err := authorize(ctx, tx, hash, center, write)
	if err != nil {
		tx.Rollback()
		return nil, actor{}, err
	}
	return tx, a, nil
}

// List returns every sitting of the center plus the existing education class
// labels a manager may pick from. Filtering by term/class is a display
// concern, so one response feeds the list and every print scope.
func (s Store) List(ctx context.Context, hash []byte, center string) (json.RawMessage, error) {
	tx, a, err := s.begin(ctx, hash, center, false)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var raw json.RawMessage
	err = tx.QueryRowContext(ctx, `
 SELECT jsonb_build_object(
  'manager',$2::boolean,
  'centerTitle',c.title,
  'classes',COALESCE((
    SELECT jsonb_agg(label ORDER BY label) FROM (
      SELECT DISTINCT btrim(g.title || ' ' || t.title || ' ' || x.title) AS label
      FROM education_classes x
      JOIN education_catalog g ON g.center=x.center AND g.id=x.grade_id
      JOIN education_catalog t ON t.center=x.center AND t.id=x.track_id
      WHERE x.center=$1 AND x.active AND x.deleted_at IS NULL
    ) labels
  ),'[]'),
  'items',COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id',e.id,'term',e.term,'subject',e.subject,'classLabel',e.class_label,
      'examDate',e.exam_date,'startMinute',e.start_minute,'duration',e.duration,
      'room',e.room,'note',e.note
    ) ORDER BY e.exam_date,e.start_minute,e.class_label,e.subject,e.id)
    FROM exam_schedules e WHERE e.center=$1
  ),'[]')
 ) FROM centers c WHERE c.slug=$1`, center, a.Manager).Scan(&raw)
	return raw, err
}

func (s Store) Create(ctx context.Context, hash []byte, center string, p Input) (string, error) {
	if err := p.validate(); err != nil {
		return "", err
	}
	tx, a, err := s.begin(ctx, hash, center, true)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var id string
	err = tx.QueryRowContext(ctx, `
 INSERT INTO exam_schedules(center,term,subject,class_label,exam_date,start_minute,duration,room,note,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
		center, p.Term, p.Subject, p.ClassLabel, p.ExamDate, p.StartMinute, p.Duration, p.Room, p.Note, a.ID).Scan(&id)
	if err != nil {
		return "", err
	}
	return id, tx.Commit()
}

func (s Store) Update(ctx context.Context, hash []byte, center, id string, p Input) error {
	if !uuid.MatchString(id) {
		return Invalid
	}
	if err := p.validate(); err != nil {
		return err
	}
	tx, _, err := s.begin(ctx, hash, center, true)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, `
 UPDATE exam_schedules SET term=$3,subject=$4,class_label=$5,exam_date=$6,
  start_minute=$7,duration=$8,room=$9,note=$10,updated_at=now()
 WHERE center=$1 AND id=$2`,
		center, id, p.Term, p.Subject, p.ClassLabel, p.ExamDate, p.StartMinute, p.Duration, p.Room, p.Note)
	if err != nil {
		return err
	}
	return changed(result, tx)
}

func (s Store) Delete(ctx context.Context, hash []byte, center, id string) error {
	if !uuid.MatchString(id) {
		return Invalid
	}
	tx, _, err := s.begin(ctx, hash, center, true)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, `DELETE FROM exam_schedules WHERE center=$1 AND id=$2`, center, id)
	if err != nil {
		return err
	}
	return changed(result, tx)
}

func changed(result sql.Result, tx *sql.Tx) error {
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return NotFound
	}
	return tx.Commit()
}
