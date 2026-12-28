package reports

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"time"
)

// Aggregate shortcuts match the summary predicates rather than one exclusive row status.
const learningFilter = `($11='' OR status=$11
 OR ($11='not_submitted' AND state='published' AND kind='assignment' AND submission_version=0 AND review_status='')
 OR ($11='all_late' AND state='published' AND submission_version>0 AND late)
 OR ($11='all_submitted' AND state='published' AND submission_version>0)
 OR ($11='awaiting_result' AND state='published' AND review_status=''))`

const learningStatusSQL = `CASE WHEN la.state='cancelled' THEN 'cancelled' WHEN r.status='exempt' THEN 'exempt' WHEN r.status='scored' THEN 'scored' WHEN la.kind='assignment' AND su.version IS NULL AND la.due_at<now() THEN 'overdue' WHEN la.kind='assignment' AND su.version IS NULL THEN 'missing' WHEN su.late THEN 'late' WHEN su.version IS NOT NULL THEN 'submitted' ELSE 'unreleased' END`

const learningAudienceJoins = `FROM learning_activities la JOIN learning_audience au ON au.center=la.center AND au.activity_id=la.id JOIN education_offerings o ON o.center=la.center AND o.id=la.offering_id JOIN education_classes k ON k.center=o.center AND k.id=o.class_id
 LEFT JOIN LATERAL(SELECT version,submitted_at,late FROM learning_submissions WHERE center=la.center AND activity_id=la.id AND account_id=au.account_id ORDER BY version DESC LIMIT 1)su ON true
 LEFT JOIN LATERAL(SELECT status,score,feedback,released_at FROM learning_reviews WHERE center=la.center AND activity_id=la.id AND account_id=au.account_id AND released_at IS NOT NULL ORDER BY revision DESC LIMIT 1)r ON true`

const learningMetrics = `count(*),count(*) FILTER(WHERE state='published' AND kind='assignment'),count(*) FILTER(WHERE state='published' AND kind='assignment' AND submission_version=0 AND review_status=''),count(*) FILTER(WHERE status='overdue'),count(*) FILTER(WHERE state='published' AND submission_version>0),count(*) FILTER(WHERE state='published' AND submission_version>0 AND late),count(*) FILTER(WHERE state='published' AND review_status='scored'),count(*) FILTER(WHERE state='published' AND review_status='exempt'),count(*) FILTER(WHERE state='published' AND review_status=''),count(*) FILTER(WHERE state='cancelled')`

func learningSummaryDest(v *LearningSummary) []any {
	return []any{&v.Total, &v.Assignments, &v.Missing, &v.Overdue, &v.Submitted, &v.Late, &v.Scored, &v.Exempt, &v.Unreleased, &v.Cancelled}
}

func learningCTE() string {
	return `WITH report AS(SELECT la.id,la.offering_id,o.title course_title,k.title class_title,la.title,la.body,la.kind,la.module_title,la.state,la.opens_at,la.due_at,la.timezone,la.max_score,
 COALESCE(su.version,0) submission_version,su.submitted_at,COALESCE(su.late,false) late,COALESCE(r.status,'') review_status,CASE WHEN r.status='scored' THEN r.score ELSE NULL END score,COALESCE(r.feedback,'') feedback,r.released_at,
 ` + learningStatusSQL + ` status
 ` + learningAudienceJoins + `
 WHERE la.center=$1 AND au.account_id=$2 AND ` + courseAllowed + ` AND la.state IN('published','cancelled') AND la.opens_at<=now() AND la.audience_on BETWEEN $5::date AND $6::date AND ($7='' OR la.offering_id::text=$7) AND ($8=0 OR la.module_index=$8) AND ($9='' OR o.year_id::text=$9) AND ($10='' OR o.class_id::text=$10)) `
}
func readLearning(ctx context.Context, tx *sql.Tx, c string, a scope, q Query, all bool) (LearningReport, error) {
	out := LearningReport{Authority: a.Authority, Query: q, Rows: Page[LearningRow]{Items: []LearningRow{}, Page: q.Page, PageSize: 20}, Standings: []CourseStanding{}, CheckedAt: timestamp()}
	if !a.Learning {
		return out, access.Denied
	}
	q = clip(q, a)
	out.Query = q
	if q.StartsOn > q.EndsOn {
		return out, nil
	}
	cte := learningCTE()
	args := []any{c, a.ID, a.ActorID, a.Assigned, q.StartsOn, q.EndsOn, q.OfferingID, q.Module, q.YearID, q.ClassID}
	e := tx.QueryRowContext(ctx, cte+"SELECT "+learningMetrics+" FROM report", args...).Scan(learningSummaryDest(&out.Summary)...)
	if e != nil {
		return out, e
	}
	out.Labels, e = labelsForMatchedReport(ctx, tx, c, q.YearID, q.ClassID, q.OfferingID, q.Module, out.Summary.Total)
	if e != nil {
		return out, e
	}
	args = append(args, q.Status)
	if e = tx.QueryRowContext(ctx, cte+"SELECT count(*) FROM report WHERE "+learningFilter, args...).Scan(&out.Rows.Total); e != nil {
		return out, e
	}
	size, offset := 20, (q.Page-1)*20
	if all {
		if out.Rows.Total > 5000 {
			return out, Limit
		}
		size = 5000
		offset = 0
		out.Rows.Page = 1
		out.Rows.PageSize = 5000
	}
	rows, e := tx.QueryContext(ctx, cte+`SELECT id,offering_id,course_title,class_title,title,body,kind,module_title,state,opens_at,due_at,timezone,submission_version,submitted_at,late,review_status,score,max_score,feedback,released_at,status FROM report WHERE `+learningFilter+` ORDER BY CASE WHEN $11 IN('not_submitted','missing','overdue') THEN due_at END ASC,due_at DESC,id LIMIT $12 OFFSET $13`, append(args, size, offset)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v LearningRow
		var opens, due time.Time
		var submitted, released sql.NullTime
		if e = rows.Scan(&v.ID, &v.OfferingID, &v.CourseTitle, &v.ClassTitle, &v.Title, &v.Body, &v.Kind, &v.ModuleTitle, &v.State, &opens, &due, &v.Timezone, &v.SubmissionVersion, &submitted, &v.Late, &v.ReviewStatus, &v.Score, &v.MaxScore, &v.Feedback, &released, &v.Status); e != nil {
			return out, e
		}
		v.OpensAt = opens.Format(time.RFC3339)
		v.DueAt = due.Format(time.RFC3339)
		if submitted.Valid {
			v.SubmittedAt = submitted.Time.Format(time.RFC3339)
		}
		if released.Valid {
			v.ReleasedAt = released.Time.Format(time.RFC3339)
		}
		out.Rows.Items = append(out.Rows.Items, v)
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	if all {
		// Per-subject standing versus classmates in the same offering, from
		// released scores in the same period. Aggregates only.
		srows, e := tx.QueryContext(ctx, `WITH per_student AS(
		 SELECT la.offering_id,o.title course_title,k.title class_title,au.account_id,
		 avg(r.score::float8/la.max_score*20) avg20,count(*) scored
		 FROM learning_activities la
		 JOIN learning_audience au ON au.center=la.center AND au.activity_id=la.id
		 JOIN education_offerings o ON o.center=la.center AND o.id=la.offering_id
		 JOIN education_classes k ON k.center=o.center AND k.id=o.class_id
		 JOIN LATERAL(SELECT status,score FROM learning_reviews WHERE center=la.center AND activity_id=la.id AND account_id=au.account_id AND released_at IS NOT NULL ORDER BY revision DESC LIMIT 1)r ON r.status='scored'
		 WHERE la.center=$1 AND `+courseAllowed+` AND la.state='published' AND la.opens_at<=now() AND la.audience_on BETWEEN $5::date AND $6::date
		 AND ($7='' OR la.offering_id::text=$7) AND ($8=0 OR la.module_index=$8) AND ($9='' OR o.year_id::text=$9) AND ($10='' OR o.class_id::text=$10) AND la.max_score>0
		 GROUP BY la.offering_id,o.title,k.title,au.account_id)
		 SELECT p.offering_id,p.course_title,p.class_title,p.avg20,
		 (SELECT avg(p2.avg20) FROM per_student p2 WHERE p2.offering_id=p.offering_id),
		 1+(SELECT count(*) FROM per_student p2 WHERE p2.offering_id=p.offering_id AND p2.avg20>p.avg20),
		 (SELECT count(*) FROM per_student p2 WHERE p2.offering_id=p.offering_id),p.scored
		 FROM per_student p WHERE p.account_id=$2 ORDER BY p.course_title,p.offering_id`, args[:10]...)
		if e != nil {
			return out, e
		}
		defer srows.Close()
		for srows.Next() {
			var v CourseStanding
			if e = srows.Scan(&v.OfferingID, &v.CourseTitle, &v.ClassTitle, &v.Average, &v.ClassAverage, &v.Rank, &v.ClassSize, &v.Scored); e != nil {
				return out, e
			}
			out.Standings = append(out.Standings, v)
		}
		if e = srows.Err(); e != nil {
			return out, e
		}
	}
	return out, nil
}
func (s Postgres) Learning(ctx context.Context, h []byte, c, student string, family bool, q Query) (LearningReport, error) {
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return LearningReport{}, e
	}
	defer tx.Rollback()
	a, e := resolve(ctx, tx, h, c, student, family)
	if e != nil {
		return LearningReport{}, e
	}
	return readLearning(ctx, tx, c, a, q, false)
}
func (s Postgres) Export(ctx context.Context, h []byte, c, student string, family bool, q Query) (Export, error) {
	out := Export{}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := resolve(ctx, tx, h, c, student, family)
	if e != nil {
		return out, e
	}
	if !a.CanExport {
		return out, access.Denied
	}
	if q.Section == "attendance" {
		v, e := readAttendance(ctx, tx, c, a, q, true)
		out.Attendance = &v
		return out, e
	}
	v, e := readLearning(ctx, tx, c, a, q, true)
	out.Learning = &v
	return out, e
}
