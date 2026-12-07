package reports

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"errors"
)

const learningOverviewSources = ` FROM learning_activities la
 JOIN education_offerings o ON o.center=la.center AND o.id=la.offering_id
 JOIN education_classes k ON k.center=o.center AND k.id=o.class_id
 JOIN education_years y ON y.center=o.center AND y.id=o.year_id
 JOIN education_catalog cat ON cat.center=o.center AND cat.id=o.course_id
 WHERE la.center=$1 AND ` + courseAllowed + `
 AND la.state IN('published','cancelled') AND la.opens_at<=now()
 AND la.audience_on BETWEEN $5::date AND $6::date
 AND ($7='' OR o.year_id::text=$7) AND ($8='' OR o.class_id::text=$8)
 AND ($9='' OR la.offering_id::text=$9) AND ($10=0 OR la.module_index=$10)`

func learningOverviewCTE() string {
	return `WITH report AS(SELECT la.id,au.account_id,a.username,a.display_name,la.state,la.kind,
 COALESCE(su.version,0) submission_version,COALESCE(su.late,false) late,COALESCE(r.status,'') review_status,` + learningStatusSQL + ` status
 ` + learningAudienceJoins + `
 JOIN accounts a ON a.id=au.account_id
 WHERE la.center=$1 AND ` + courseAllowed + ` AND la.state IN('published','cancelled') AND la.opens_at<=now()
 AND la.audience_on BETWEEN $5::date AND $6::date
 AND ($7='' OR o.year_id::text=$7) AND ($8='' OR o.class_id::text=$8) AND ($9='' OR la.offering_id::text=$9) AND ($10=0 OR la.module_index=$10)
 AND ($2='' OR a.display_name ILIKE '%'||$2||'%' OR a.username ILIKE '%'||$2||'%'))`
}

const learningOverviewPeople = `, people(account_id,username,display_name,total,assignments,missing,overdue,submitted,late,scored,exempt,unreleased,cancelled) AS(
 SELECT account_id,username,display_name,` + learningMetrics + ` FROM report GROUP BY account_id,username,display_name)`
const learningOverviewFocus = `($11='' OR ($11='missing' AND missing>0) OR ($11='overdue' AND overdue>0) OR ($11='unreleased' AND unreleased>0) OR ($11='late' AND late>0) OR ($11='scored' AND scored>0))`

func (s Postgres) LearningOverview(ctx context.Context, h []byte, c string, q OverviewQuery, export bool) (LearningOverview, error) {
	out := LearningOverview{Query: q, Rows: Page[LearningOverviewStudent]{Items: []LearningOverviewStudent{}, Page: q.Page, PageSize: 20}, CheckedAt: timestamp()}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := overviewActor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	out.AssignedOnly = !a.all
	_, e = access.Require(ctx, tx, h, c, "reports.export")
	if e != nil && !errors.Is(e, access.Denied) {
		return out, e
	}
	out.CanExport = e == nil
	if export && !out.CanExport {
		return out, access.Denied
	}
	out.Timezone, _, e = settings(ctx, tx, c)
	if e != nil {
		return out, e
	}
	args := append(overviewArgs(c, a, q), q.Module)
	cte := learningOverviewCTE()
	dest := append([]any{&out.Students, &out.Activities}, learningSummaryDest(&out.Summary)...)
	if e = tx.QueryRowContext(ctx, cte+` SELECT count(DISTINCT account_id),count(DISTINCT id),`+learningMetrics+` FROM report`, args...).Scan(dest...); e != nil {
		return out, e
	}
	out.Labels, e = labelsForMatchedReport(ctx, tx, c, q.YearID, q.ClassID, q.OfferingID, q.Module, out.Summary.Total)
	if e != nil {
		return out, e
	}
	args = append(args, q.Focus)
	if e = tx.QueryRowContext(ctx, cte+learningOverviewPeople+` SELECT count(*) FILTER(WHERE `+learningOverviewFocus+`),count(*) FILTER(WHERE missing>0),count(*) FILTER(WHERE overdue>0),count(*) FILTER(WHERE unreleased>0),count(*) FILTER(WHERE late>0),count(*) FILTER(WHERE scored>0) FROM people`, args...).Scan(&out.Rows.Total, &out.MissingStudents, &out.OverdueStudents, &out.UnreleasedStudents, &out.LateStudents, &out.ScoredStudents); e != nil {
		return out, e
	}
	size, offset := 20, (q.Page-1)*20
	if export {
		if out.Rows.Total > 5000 {
			return out, Limit
		}
		size = 5000
		offset = 0
		out.Rows.Page = 1
		out.Rows.PageSize = 5000
	}
	order := "display_name,username"
	switch q.Order {
	case "missing":
		order = "missing DESC,overdue DESC,display_name,username"
	case "overdue":
		order = "overdue DESC,missing DESC,display_name,username"
	case "unreleased":
		order = "unreleased DESC,submitted DESC,display_name,username"
	}
	rows, e := tx.QueryContext(ctx, cte+learningOverviewPeople+` SELECT username,display_name,total,assignments,missing,overdue,submitted,late,scored,exempt,unreleased,cancelled FROM people WHERE `+learningOverviewFocus+` ORDER BY `+order+` LIMIT $12 OFFSET $13`, append(args, size, offset)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v LearningOverviewStudent
		dest := append([]any{&v.Student, &v.Name}, learningSummaryDest(&v.Summary)...)
		if e = rows.Scan(dest...); e != nil {
			return out, e
		}
		out.Rows.Items = append(out.Rows.Items, v)
	}
	return out, rows.Err()
}
