package reports

import (
	"arezo/internal/access"
	"arezo/internal/marking"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"time"
	"unicode/utf8"
)

var InsightsLimit = errors.New("insights bounded dataset exceeded")

type InsightQuery struct {
	Source   string `json:"source"`
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
	YearID   string `json:"yearId"`
	TrackID  string `json:"trackId"`
	ClassID  string `json:"classId"`
	Student  string `json:"student"`
}
type InsightChoice struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}
type InsightPoint struct {
	ID    string   `json:"id"`
	Label string   `json:"label"`
	Date  string   `json:"date"`
	Total int      `json:"total"`
	Count int      `json:"count"`
	Value *float64 `json:"value"`
}
type Insights struct {
	Query          InsightQuery    `json:"query"`
	Timezone       string          `json:"timezone"`
	AssignedOnly   bool            `json:"assignedOnly"`
	Minimum        int             `json:"minimum"`
	Total          int             `json:"total"`
	Scored         int             `json:"scored"`
	Pending        int             `json:"pending"`
	Students       int             `json:"students"`
	Unclassified   int             `json:"unclassified"`
	Mean           *float64        `json:"mean"`
	Trend          []InsightPoint  `json:"trend"`
	Classes        []InsightPoint  `json:"classes"`
	Tracks         []InsightPoint  `json:"tracks"`
	Bands          []InsightPoint  `json:"bands"`
	Years          []InsightChoice `json:"years"`
	ClassOptions   []InsightChoice `json:"classOptions"`
	TrackOptions   []InsightChoice `json:"trackOptions"`
	StudentOptions []InsightChoice `json:"studentOptions"`
}
type insightObservation struct {
	person, name, year, yearTitle, track, trackTitle, class, classTitle, id, title, day string
	score                                                                               *float64
}
type insightAccumulator struct {
	InsightPoint
	sum float64
}

func (a *insightAccumulator) add(v *float64) {
	a.Total++
	if v != nil {
		a.Count++
		a.sum += *v
	}
}
func (a *insightAccumulator) finish(min int) InsightPoint {
	if a.Count >= min {
		v := a.sum / float64(a.Count)
		a.Value = &v
	}
	return a.InsightPoint
}
func normalizeInsight(q InsightQuery) (InsightQuery, error) {
	if q.Source == "" {
		q.Source = "exams"
	}
	if q.Source != "exams" && q.Source != "learning" {
		return q, Invalid
	}
	for _, id := range []string{q.YearID, q.TrackID, q.ClassID} {
		if id != "" && !uuid.MatchString(id) {
			return q, Invalid
		}
	}
	if utf8.RuneCountInString(q.Student) > 100 {
		return q, Invalid
	}
	if q.StartsOn != "" || q.EndsOn != "" {
		a, e := time.Parse("2006-01-02", q.StartsOn)
		b, f := time.Parse("2006-01-02", q.EndsOn)
		if e != nil || f != nil || b.Before(a) || b.Sub(a) > 365*24*time.Hour {
			return q, Invalid
		}
	}
	return q, nil
}
func (s Service) Insights(ctx context.Context, h []byte, c string, q InsightQuery) (Insights, error) {
	q, e := normalizeInsight(q)
	if e != nil {
		return Insights{}, e
	}
	return s.Repository.Insights(ctx, h, c, q)
}
func (s Postgres) Insights(ctx context.Context, h []byte, c string, q InsightQuery) (Insights, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	out := Insights{Query: q, Minimum: 10, Trend: []InsightPoint{}, Classes: []InsightPoint{}, Tracks: []InsightPoint{}, Bands: []InsightPoint{}, Years: []InsightChoice{}, ClassOptions: []InsightChoice{}, TrackOptions: []InsightChoice{}, StudentOptions: []InsightChoice{}}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SET LOCAL statement_timeout='15000ms'"); e != nil {
		return out, e
	}
	a, e := overviewActor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	out.AssignedOnly = !a.all
	if q.Source == "exams" {
		if !a.all {
			return out, access.Denied
		}
		if _, e = access.Require(ctx, tx, h, c, "questions.analyze"); e != nil {
			return out, e
		}
	}
	zone, today, e := settings(ctx, tx, c)
	if e != nil {
		return out, e
	}
	out.Timezone = zone
	if q.StartsOn == "" {
		end, _ := time.Parse("2006-01-02", today)
		q.StartsOn = end.AddDate(0, 0, -89).Format("2006-01-02")
		q.EndsOn = today
	}
	out.Query = q
	var observations []insightObservation
	if q.Source == "learning" {
		observations, e = insightLearning(ctx, tx, c, a, q)
	} else {
		observations, e = insightExams(ctx, tx, c, q)
	}
	if e != nil {
		return out, e
	}
	out = aggregateInsights(out, observations)
	if len(out.Classes) > 200 || len(out.Tracks) > 200 || len(out.Trend) > 200 {
		return out, InsightsLimit
	}
	return out, tx.Commit()
}
func insightLearning(ctx context.Context, tx *sql.Tx, c string, a actor, q InsightQuery) ([]insightObservation, error) {
	// The activity's own offering/class is the source, not today's student group.
	rows, e := tx.QueryContext(ctx, `SELECT au.account_id::text,u.username,u.display_name,o.year_id,y.title,k.track_id,t.title,k.id,k.title,la.id,la.title,la.audience_on::text,coalesce(r.status,''),r.score,la.max_score `+learningAudienceJoins+`
 JOIN accounts u ON u.id=au.account_id JOIN education_years y ON y.center=o.center AND y.id=o.year_id JOIN education_catalog t ON t.center=k.center AND t.id=k.track_id
 WHERE la.center=$1 AND ($2::boolean OR `+assignedCourse+`) AND la.state='published' AND coalesce(r.status,'')<>'exempt' AND la.opens_at<=now() AND la.audience_on BETWEEN $4::date AND $5::date AND ($6='' OR o.year_id::text=$6)
 ORDER BY la.audience_on,la.id,au.account_id LIMIT 5001`, c, a.all, a.ID, q.StartsOn, q.EndsOn, q.YearID)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []insightObservation{}
	for rows.Next() {
		var v insightObservation
		var account, status string
		var score sql.NullInt64
		var maximum int64
		if e = rows.Scan(&account, &v.person, &v.name, &v.year, &v.yearTitle, &v.track, &v.trackTitle, &v.class, &v.classTitle, &v.id, &v.title, &v.day, &status, &score, &maximum); e != nil {
			return nil, e
		}
		if status == "exempt" {
			continue
		}
		if status == "scored" && score.Valid && maximum > 0 {
			x := 100 * float64(score.Int64) / float64(maximum)
			v.score = &x
		}
		out = append(out, v)
		if len(out) > 5000 {
			return nil, InsightsLimit
		}
	}
	return out, rows.Err()
}
func insightExams(ctx context.Context, tx *sql.Tx, c string, q InsightQuery) ([]insightObservation, error) {
	// Choose latest submission over the entire exam first; date filtering must
	// never resurrect an older attempt. Dated current enrolment is explicitly
	// not claimed to be an immutable historical snapshot.
	rows, e := tx.QueryContext(ctx, `WITH latest AS(SELECT DISTINCT ON(exam_id,account_id) * FROM exam_attempts WHERE center=$1 AND submitted_at IS NOT NULL ORDER BY exam_id,account_id,submitted_at DESC,number DESC,id DESC)
 SELECT u.username,u.display_name,a.exam_id,e.content->>'title',to_char(a.submitted_at AT TIME ZONE e.timezone,'YYYY-MM-DD'),
 coalesce(m.year_id,''),coalesce(m.year_title,''),coalesce(m.track_id,''),coalesce(m.track_title,''),coalesce(m.class_id,''),coalesce(m.class_title,''),
 (SELECT jsonb_agg(jsonb_build_object('id',question_id,'version',question_version,'points',(content->>'points100')::int)) FROM exam_questions WHERE center=e.center AND exam_id=e.id),
 (SELECT jsonb_agg(jsonb_build_object('id',x->>'id','version',x->'version')) FROM jsonb_array_elements(a.questions)x),
 r.payload->>'score100',r.payload->>'points100',r.payload->>'pending',
 (SELECT jsonb_agg(jsonb_build_object('id',x->>'questionId','score',x->'score100','points',x->'points100')) FROM jsonb_array_elements(r.payload->'rows')x)
 FROM latest a JOIN exams e ON e.center=a.center AND e.id=a.exam_id JOIN accounts u ON u.id=a.account_id
 LEFT JOIN LATERAL(SELECT min(n.year_id::text) AS year_id,min(y.title) year_title,min(n.track_id::text) AS track_id,min(t.title) track_title,min(k.id::text) AS class_id,min(k.title) class_title
 FROM student_enrollments n JOIN education_years y ON y.center=n.center AND y.id=n.year_id JOIN education_catalog t ON t.center=n.center AND t.id=n.track_id
 LEFT JOIN student_class_memberships cm ON cm.center=n.center AND cm.enrollment_id=n.id AND cm.deleted_at IS NULL AND (a.submitted_at AT TIME ZONE e.timezone)::date BETWEEN cm.starts_on AND cm.ends_on
 LEFT JOIN education_classes k ON k.center=cm.center AND k.id=cm.class_id
 WHERE n.center=a.center AND n.account_id=a.account_id AND n.deleted_at IS NULL AND (a.submitted_at AT TIME ZONE e.timezone)::date BETWEEN n.starts_on AND n.ends_on
 HAVING count(*)=1)m ON true
 LEFT JOIN marking_sheets s ON s.center=a.center AND s.attempt_id=a.id
 LEFT JOIN LATERAL(SELECT payload FROM marking_releases WHERE center=s.center AND sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=coalesce((SELECT max(version) FROM marking_key_versions WHERE center=e.center AND exam_id=e.id),0) ORDER BY version DESC LIMIT 1)r ON true
 WHERE e.published_at IS NOT NULL AND e.deleted_at IS NULL AND (a.submitted_at AT TIME ZONE e.timezone)::date BETWEEN $2::date AND $3::date AND ($4='' OR m.year_id=$4)
 ORDER BY a.submitted_at,a.exam_id,u.username LIMIT 5001`, c, q.StartsOn, q.EndsOn, q.YearID)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []insightObservation{}
	for rows.Next() {
		var v insightObservation
		var expected, snapshots, items []byte
		var total, points, pending sql.NullInt64
		if e = rows.Scan(&v.person, &v.name, &v.id, &v.title, &v.day, &v.year, &v.yearTitle, &v.track, &v.trackTitle, &v.class, &v.classTitle, &expected, &snapshots, &total, &points, &pending, &items); e != nil {
			return nil, e
		}
		if total.Valid && points.Valid && pending.Valid && pending.Int64 == 0 {
			if x, ok := marking.ValidatedPublishedPercent(expected, snapshots, items, total.Int64, points.Int64); ok {
				v.score = &x
			}
		}
		out = append(out, v)
		if len(out) > 5000 {
			return nil, InsightsLimit
		}
	}
	return out, rows.Err()
}
func aggregateInsights(out Insights, all []insightObservation) Insights {
	choices := []map[string]string{{}, {}, {}, {}}
	classes, tracks, trend := map[string]*insightAccumulator{}, map[string]*insightAccumulator{}, map[string]*insightAccumulator{}
	people := map[string]bool{}
	summary := insightAccumulator{}
	labels := []string{"کمتر از صفر", "۰ تا کمتر از ۲۵٪", "۲۵ تا کمتر از ۵۰٪", "۵۰ تا کمتر از ۷۵٪", "۷۵ تا ۱۰۰٪", "بیشتر از ۱۰۰٪"}
	bands := make([]InsightPoint, 6)
	for i := range bands {
		bands[i] = InsightPoint{ID: fmt.Sprint(i), Label: labels[i]}
	}
	add := func(m map[string]*insightAccumulator, id, label, day string, v *float64) {
		if id == "" {
			id = "unclassified"
			label = "دسته‌بندی‌نشده"
		}
		if m[id] == nil {
			m[id] = &insightAccumulator{InsightPoint: InsightPoint{ID: id, Label: label, Date: day}}
		}
		if day < m[id].Date {
			m[id].Date = day
		}
		m[id].add(v)
	}
	for _, v := range all {
		for i, p := range [][2]string{{v.year, v.yearTitle}, {v.class, v.classTitle}, {v.track, v.trackTitle}, {v.person, v.name}} {
			if i == 1 && out.Query.TrackID != "" && v.track != out.Query.TrackID {
				continue
			}
			if i == 3 && (out.Query.TrackID != "" && v.track != out.Query.TrackID || out.Query.ClassID != "" && v.class != out.Query.ClassID) {
				continue
			}
			if p[0] != "" {
				choices[i][p[0]] = p[1]
			}
		}
		q := out.Query
		if q.TrackID != "" && v.track != q.TrackID || q.ClassID != "" && v.class != q.ClassID || q.Student != "" && v.person != q.Student {
			continue
		}
		people[v.person] = true
		summary.add(v.score)
		if v.class == "" || v.track == "" {
			out.Unclassified++
		}
		add(classes, v.class, v.classTitle, "", v.score)
		add(tracks, v.track, v.trackTitle, "", v.score)
		if q.Source == "exams" {
			add(trend, v.id, v.title, v.day, v.score)
		} else {
			day, _ := time.Parse("2006-01-02", v.day)
			start := day.AddDate(0, 0, -(int(day.Weekday())+1)%7).Format("2006-01-02")
			add(trend, start, start, start, v.score)
		}
		if v.score != nil {
			i := 1
			switch {
			case *v.score < 0:
				i = 0
			case *v.score < 25:
				i = 1
			case *v.score < 50:
				i = 2
			case *v.score < 75:
				i = 3
			case *v.score <= 100:
				i = 4
			default:
				i = 5
			}
			bands[i].Count++
		}
	}
	if out.Query.Source == "learning" {
		start, e := time.Parse("2006-01-02", out.Query.StartsOn)
		end, f := time.Parse("2006-01-02", out.Query.EndsOn)
		if e == nil && f == nil {
			start = start.AddDate(0, 0, -(int(start.Weekday())+1)%7)
			for !start.After(end) {
				id := start.Format("2006-01-02")
				if trend[id] == nil {
					trend[id] = &insightAccumulator{InsightPoint: InsightPoint{ID: id, Label: id, Date: id}}
				}
				start = start.AddDate(0, 0, 7)
			}
		}
	}
	minimum := out.Minimum
	if out.Query.Student != "" {
		minimum = 1
	}
	out.Minimum = minimum
	out.Total = summary.Total
	out.Scored = summary.Count
	out.Pending = out.Total - out.Scored
	out.Students = len(people)
	out.Mean = summary.finish(minimum).Value
	finish := func(m map[string]*insightAccumulator, byDate bool) []InsightPoint {
		a := []InsightPoint{}
		for _, p := range m {
			a = append(a, p.finish(minimum))
		}
		sort.Slice(a, func(i, j int) bool {
			if byDate && a[i].Date != a[j].Date {
				return a[i].Date < a[j].Date
			}
			if a[i].Label != a[j].Label {
				return a[i].Label < a[j].Label
			}
			return a[i].ID < a[j].ID
		})
		return a
	}
	out.Classes = finish(classes, false)
	out.Tracks = finish(tracks, false)
	out.Trend = finish(trend, true)
	for i := range bands {
		bands[i].Total = out.Scored
		if out.Scored >= minimum {
			v := float64(bands[i].Count)
			bands[i].Value = &v
		}
	}
	out.Bands = bands
	for i, target := range []*[]InsightChoice{&out.Years, &out.ClassOptions, &out.TrackOptions, &out.StudentOptions} {
		for id, title := range choices[i] {
			*target = append(*target, InsightChoice{ID: id, Title: title})
		}
		sort.Slice(*target, func(a, b int) bool {
			x, y := (*target)[a], (*target)[b]
			if x.Title != y.Title {
				return x.Title < y.Title
			}
			return x.ID < y.ID
		})
	}
	return out
}
