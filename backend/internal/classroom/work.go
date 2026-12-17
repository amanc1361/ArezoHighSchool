package classroom

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"strconv"
	"time"
)

func (s Postgres) Submit(ctx context.Context, h []byte, c, id string, v SubmitCommand) (out Result, result error) {
	defer func() { result = mutationError(result) }()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if e = lock(ctx, tx, c, id); e != nil {
		return out, e
	}
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	activity, course, e := loadActivity(ctx, tx, c, id, a)
	if e != nil {
		return out, e
	}
	if course.Staff || !a.mine {
		return out, access.Denied
	}
	prior, hash, e := commandPrior(ctx, tx, c, a, id, v)
	if e != nil {
		return out, e
	}
	if prior != nil {
		return *prior, nil
	}
	if !activity.CanSubmit {
		return out, RuleError{"تحویل در این وضعیت مجاز نیست؛ زمان، لغو فعالیت یا انتشار نمره را بررسی کنید."}
	}
	own, e := learner(ctx, tx, c, id, a.ID, false)
	if e != nil {
		return out, e
	}
	if own.SubmissionVersion != v.ExpectedVersion {
		return out, Conflict
	}
	version := v.ExpectedVersion + 1
	due, e := local(activity.DueAt, activity.Timezone)
	if e != nil {
		return out, e
	}
	late := time.Now().After(due)
	for _, file := range v.FileIDs {
		var valid bool
		if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM learning_files WHERE center=$1 AND id::text=$2 AND activity_id::text=$3 AND owner_id=$4)", c, file, id, a.ID).Scan(&valid); e != nil {
			return out, e
		}
		if !valid {
			return out, RuleError{"فقط فایل‌های بارگذاری‌شدهٔ خودتان برای همین فعالیت قابل تحویل‌اند."}
		}
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO learning_submissions(center,activity_id,account_id,version,body,late) VALUES($1,$2,$3,$4,$5,$6)", c, id, a.ID, version, v.Body, late); e != nil {
		return out, e
	}
	for _, file := range v.FileIDs {
		if _, e = tx.ExecContext(ctx, "INSERT INTO learning_submission_files VALUES($1,$2,$3,$4,$5)", c, id, a.ID, version, file); e != nil {
			return out, e
		}
	}
	out = Result{ID: id, Revision: version}
	if e = audit(ctx, tx, c, id, a, "submit", "", struct {
		AccountID int64
		Version   int
	}{a.ID, version}); e != nil {
		return out, e
	}
	return out, finish(ctx, tx, c, a, v.RequestID, hash, out)
}
func (s Postgres) Review(ctx context.Context, h []byte, c, id string, account int64, v ReviewCommand) (out Result, result error) {
	defer func() { result = mutationError(result) }()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if e = lock(ctx, tx, c, id); e != nil {
		return out, e
	}
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	activity, course, e := loadActivity(ctx, tx, c, id, a)
	if e != nil {
		return out, e
	}
	if !course.Staff || v.Action == "grade" && !course.CanGrade || v.Action == "release" && !course.CanRelease {
		return out, access.Denied
	}
	prior, hash, e := commandPrior(ctx, tx, c, a, id+"/"+strconv.FormatInt(account, 10), v)
	if e != nil {
		return out, e
	}
	if prior != nil {
		return *prior, nil
	}
	out, e = reviewInTransaction(ctx, tx, c, id, account, a, activity, v)
	if e != nil {
		return out, e
	}
	return out, finish(ctx, tx, c, a, v.RequestID, hash, out)
}

func reviewInTransaction(ctx context.Context, tx *sql.Tx, c, id string, account int64, a actor, activity Activity, v ReviewCommand) (out Result, err error) {
	var e error
	if activity.State != "published" {
		return out, RuleError{"فقط فعالیت منتشرشده و لغونشده قابل ارزیابی است."}
	}
	opens, e := local(activity.OpensAt, activity.Timezone)
	if e != nil {
		return out, e
	}
	if time.Now().Before(opens) {
		return out, RuleError{"ارزیابی پیش از آغاز فعالیت مجاز نیست."}
	}
	person, e := learner(ctx, tx, c, id, account, true)
	if e != nil {
		return out, e
	}
	revision := 0
	if person.Review != nil {
		revision = person.Review.Revision
	}
	if revision != v.ExpectedRevision || person.SubmissionVersion != v.SubmissionVersion {
		return out, Conflict
	}
	if v.Action == "grade" {
		if activity.Kind == "assignment" && person.SubmissionVersion == 0 && v.Status != "exempt" {
			return out, RuleError{"برای تکلیف تحویل‌نشده نمره ثبت نمی‌شود؛ تحویل هنرجو یا معافیت صریح لازم است."}
		}
		if v.Score > activity.MaxScore {
			return out, RuleError{"نمره از سقف تعیین‌شدهٔ همین فعالیت بیشتر است."}
		}
		if person.Review != nil && v.Reason == "" {
			return out, RuleError{"اصلاح ارزیابی به دلیل نیاز دارد."}
		}
		out = Result{ID: id, Revision: revision + 1}
		if _, e = tx.ExecContext(ctx, "INSERT INTO learning_reviews(center,activity_id,account_id,revision,submission_version,status,score,feedback,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", c, id, account, out.Revision, person.SubmissionVersion, v.Status, v.Score, v.Feedback, a.ID); e != nil {
			return out, e
		}
	} else {
		if person.Review == nil || person.Review.SubmissionVersion != person.SubmissionVersion {
			return out, RuleError{"ارزیابی معتبرِ آخرین تحویل را ابتدا ذخیره کنید."}
		}
		if person.Review.ReleasedAt != "" {
			return out, RuleError{"این نسخهٔ ارزیابی قبلاً منتشر شده است."}
		}
		out = Result{ID: id, Revision: revision}
		if _, e = tx.ExecContext(ctx, "UPDATE learning_reviews SET released_at=now() WHERE center=$1 AND activity_id::text=$2 AND account_id=$3 AND revision=$4 AND released_at IS NULL", c, id, account, revision); e != nil {
			return out, e
		}
	}
	if e = audit(ctx, tx, c, id, a, v.Action, v.Reason, struct {
		AccountID int64
		Review    ReviewCommand
	}{account, v}); e != nil {
		return out, e
	}
	return out, nil
}
func (s Postgres) Work(ctx context.Context, h []byte, c, id string, account int64, p, rp int) (Work, error) {
	out := Work{Submissions: Page[Submission]{Items: []Submission{}, Page: p, PageSize: 10}, Reviews: Page[Review]{Items: []Review{}, Page: rp, PageSize: 10}}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	out.Activity, out.Course, e = loadActivity(ctx, tx, c, id, a)
	if e != nil {
		return out, e
	}
	if !out.Course.Staff {
		if account != 0 && account != a.ID {
			return out, access.Denied
		}
		account = a.ID
	}
	if account == 0 {
		return out, Invalid
	}
	out.Learner, e = learner(ctx, tx, c, id, account, out.Course.Staff)
	if e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM learning_submissions WHERE center=$1 AND activity_id::text=$2 AND account_id=$3", c, id, account).Scan(&out.Submissions.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT version,body,submitted_at,late FROM learning_submissions WHERE center=$1 AND activity_id::text=$2 AND account_id=$3 ORDER BY version DESC LIMIT 10 OFFSET $4", c, id, account, (p-1)*10)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var v Submission
		var at time.Time
		if e = rows.Scan(&v.Version, &v.Body, &at, &v.Late); e != nil {
			rows.Close()
			return out, e
		}
		v.SubmittedAt = at.Format(time.RFC3339)
		out.Submissions.Items = append(out.Submissions.Items, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for i := range out.Submissions.Items {
		out.Submissions.Items[i].Files, e = fileRows(ctx, tx, "SELECT "+fileColumns+" FROM learning_submission_files sf JOIN learning_files f ON f.center=sf.center AND f.id=sf.file_id WHERE sf.center=$1 AND sf.activity_id::text=$2 AND sf.account_id=$3 AND sf.version=$4 ORDER BY f.name", c, id, account, out.Submissions.Items[i].Version)
		if e != nil {
			return out, e
		}
	}
	where := `center=$1 AND activity_id::text=$2 AND account_id=$3 AND ($4::boolean OR released_at IS NOT NULL)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM learning_reviews WHERE "+where, c, id, account, out.Course.Staff).Scan(&out.Reviews.Total); e != nil {
		return out, e
	}
	rows, e = tx.QueryContext(ctx, "SELECT "+reviewColumns+" FROM learning_reviews WHERE "+where+" ORDER BY revision DESC LIMIT 10 OFFSET $5", c, id, account, out.Course.Staff, (rp-1)*10)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := reviewRow(rows)
		if e != nil {
			return out, e
		}
		out.Reviews.Items = append(out.Reviews.Items, *v)
	}
	return out, rows.Err()
}
