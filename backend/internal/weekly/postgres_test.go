package weekly

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	"arezo/internal/timetable"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
)

func TestWeeklyPlanIntegrity(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated database")
	}
	ctx := context.Background()
	db, e := sql.Open("postgres", url)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = migrations.Apply(ctx, db, true); e != nil {
		t.Fatal(e)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	uid := func() string {
		t.Helper()
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	c := "weekly-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'جلسات','',99)", c)
	users := []string{c + "-admin", c + "-viewer", c + "-teacher", c + "-student"}
	for i, user := range users {
		role := "teacher"
		if i == 3 {
			role = "student"
		}
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", user)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", user, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['calendar.weekly.manage','calendar.weekly.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	exec("UPDATE memberships SET grants=ARRAY['calendar.weekly.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[1])
	session := func(user string) []byte {
		h := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", h[:], c, user)
		return h[:]
	}
	h, vh, sh := session(users[0]), session(users[1]), session(users[3])
	s := Service{Repository: Postgres{db}}
	year, track, grade, course, cl, period, kind, room, off, instructor, equipment := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال جلسه','2080-01-01','2080-12-31',60)", c, year)
	exec("INSERT INTO education_catalog(center,id,kind,code,title) VALUES($1,$2,'track','t','رشته'),($1,$3,'grade','g','پایه')", c, track, grade)
	exec("INSERT INTO education_catalog(center,id,kind,code,title,track_id) VALUES($1,$2,'course','d','درس',$3)", c, course, track)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره','2080-01-01','2080-12-31')", c, period, year)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'a','کلاس',20)", c, cl, year, track, grade)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','r','نوع'),($1,$3,'equipment','e','تجهیز')", c, kind, equipment)
	exec("INSERT INTO education_spaces(center,id,kind_id,code,title,capacity) VALUES($1,$2,$3,'r','کارگاه',20)", c, room, kind)
	exec("INSERT INTO education_space_equipment(center,space_id,equipment_id,quantity) VALUES($1,$2,$3,20)", c, room, equipment)
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائه جلسه',20,1200,600,ARRAY[60,120],$7,$8)", c, off, year, period, cl, course, kind, room)
	exec("INSERT INTO education_offering_equipment(center,offering_id,equipment_id,quantity) VALUES($1,$2,$3,20)", c, off, equipment)
	availability := []map[string]int{}
	for day := 0; day < 7; day++ {
		availability = append(availability, map[string]int{"day": day, "start": 480, "end": 1080})
	}
	raw, _ := json.Marshal(availability)
	exec("INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability) SELECT $1,$2,$3,id,120,240,$4 FROM accounts WHERE username=$5", c, instructor, year, string(raw), users[2])
	exec("INSERT INTO education_instructor_courses(center,instructor_id,course_id) VALUES($1,$2,$3)", c, instructor, course)
	exec("INSERT INTO education_offering_instructors VALUES($1,$2,$3,$4)", c, off, year, instructor)
	shift, sat, sun, mon, brk, second := uid(), uid(), uid(), uid(), uid(), uid()
	bells := timetable.Service{Repository: timetable.Postgres{DB: db}}
	exec("UPDATE memberships SET grants=array_append(grants,'calendar.bells.manage') WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	pattern, e := bells.Save(ctx, h, c, "", timetable.Command{RequestID: uid(), Reason: "تعریف زنگ", Value: timetable.Input{YearID: year, PeriodID: period, Title: "ساعت‌بندی", StartsOn: "2080-01-01", EndsOn: "2080-12-31", Active: true, Shifts: []timetable.Shift{{ID: shift, Title: "صبح"}}, Slots: []timetable.Slot{{ID: sat, ShiftID: shift, Weekday: 6, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}, {ID: brk, ShiftID: shift, Weekday: 6, Title: "استراحت", Kind: "break", StartMinute: 540, EndMinute: 555}, {ID: second, ShiftID: shift, Weekday: 6, Title: "دوم", Kind: "teaching", StartMinute: 555, EndMinute: 615}, {ID: sun, ShiftID: shift, Weekday: 0, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}, {ID: mon, ShiftID: shift, Weekday: 1, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}}}})
	if e != nil {
		t.Fatal(e)
	}
	v := Input{YearID: year, PatternID: pattern.ID, Title: "برنامه", ClassIDs: []string{cl}, Goals: []Goal{{OfferingID: off, Minutes: 120}}, Entries: []Entry{{ID: uid(), ClassID: cl, OfferingID: off, SpaceID: room, SlotIDs: []string{sat}, InstructorIDs: []string{instructor}, LessonKind: "theory"}}, Active: true}
	check := func(id string, v Input) Detail {
		t.Helper()
		d, e := s.Check(ctx, h, c, id, v)
		if e != nil {
			t.Fatal(e)
		}
		return d
	}
	has := func(d Detail, code string) bool {
		for _, i := range d.Report.Blockers {
			if i.Code == code {
				return true
			}
		}
		return false
	}
	first := check("", v)
	if !first.Report.Feasible || len(first.Report.Progress) != 1 || first.Report.Progress[0].WeeklyMinutes != 60 {
		t.Fatal(first.Report)
	}

	// Time suggestions are a read-only search over the same weekly checker.
	original, _ := json.Marshal(v)
	suggested, err := s.Suggest(ctx, h, c, SuggestionQuery{Value: v, Entry: v.Entries[0]})
	if err != nil || len(suggested.Items) != 4 || suggested.Checked != 4 || suggested.Total != 4 || suggested.Limited {
		t.Fatal(suggested, err)
	}
	for _, item := range suggested.Items {
		trial := v
		trial.Entries = append([]Entry{}, v.Entries...)
		trial.Entries[0].SlotIDs = item.SlotIDs
		if !check("", trial).Report.Feasible {
			t.Fatal("invalid suggested window", item)
		}
	}
	after, _ := json.Marshal(v)
	if string(original) != string(after) {
		t.Fatal("suggestion mutated input")
	}
	var plans int
	if e = db.QueryRow("SELECT count(*) FROM calendar_weekly_plans WHERE center=$1", c).Scan(&plans); e != nil || plans != 0 {
		t.Fatal("suggestion saved plan", plans, e)
	}
	freshEntry := v.Entries[0]
	freshEntry.ID = uid()
	pinned, err := s.Suggest(ctx, h, c, SuggestionQuery{Value: v, Entry: freshEntry})
	if err != nil || len(pinned.Items) != 3 {
		t.Fatal("pinned lesson not respected", pinned, err)
	}
	for _, item := range pinned.Items {
		if item.Weekday == 6 && item.StartMinute == 480 {
			t.Fatal("overlapping suggestion")
		}
	}
	for _, denied := range [][]byte{vh, sh} {
		if _, err = s.Suggest(ctx, denied, c, SuggestionQuery{Value: v, Entry: v.Entries[0]}); !errors.Is(err, access.Denied) {
			t.Fatal("suggestion permission", err)
		}
	}
	if _, err = s.Suggest(ctx, h, "school", SuggestionQuery{Value: v, Entry: v.Entries[0]}); !errors.Is(err, access.Denied) {
		t.Fatal("suggestion center boundary", err)
	}
	// Fixed requested duration: the explicit break contributes no teaching minutes.
	multiEntry := v.Entries[0]
	multiEntry.SlotIDs = []string{sat, second}
	pair, err := s.Suggest(ctx, h, c, SuggestionQuery{Value: v, Entry: multiEntry})
	if err != nil || len(pair.Items) != 1 || pair.Items[0].Minutes != 120 || pair.Items[0].EndMinute != 615 {
		t.Fatal(pair, err)
	}
	// More candidate windows than the bounded check budget, all rejected by the
	// offering's duration rule. This is explicitly not an infeasibility proof.
	tiny := []timetable.Slot{}
	for n := 0; n < 40; n++ {
		tiny = append(tiny, timetable.Slot{ID: uid(), ShiftID: shift, Weekday: 6, Title: fmt.Sprint("ریز ", n), Kind: "teaching", StartMinute: 480 + n*5, EndMinute: 485 + n*5})
	}
	tinyPattern, err := bells.Save(ctx, h, c, "", timetable.Command{RequestID: uid(), Reason: "پذیرش حد جستجو", Value: timetable.Input{YearID: year, PeriodID: period, Title: "جستجوی محدود", StartsOn: "2080-01-01", EndsOn: "2080-12-31", Active: true, Shifts: []timetable.Shift{{ID: shift, Title: "صبح"}}, Slots: tiny}})
	if err != nil {
		t.Fatal(err)
	}
	boundedValue := v
	boundedValue.PatternID = tinyPattern.ID
	boundedValue.Entries = []Entry{}
	tinyEntry := v.Entries[0]
	tinyEntry.SlotIDs = []string{tiny[0].ID}
	bounded, err := s.Suggest(ctx, h, c, SuggestionQuery{Value: boundedValue, Entry: tinyEntry})
	if err != nil || bounded.Checked != SuggestionChecks || bounded.Total != 40 || !bounded.Limited || len(bounded.Items) != 0 || len(bounded.Blockers) == 0 {
		t.Fatal(bounded, err)
	}

	// Joint search must return complete, feasible alternatives while respecting
	// pinned entries and never saving a proposal.
	joint := v
	joint.Entries = append([]Entry{}, v.Entries...)
	jointEntry := v.Entries[0]
	jointEntry.ID = uid()
	jointEntry.SlotIDs = []string{second}
	joint.Entries = append(joint.Entries, jointEntry)
	query := ReplanQuery{Value: joint, MoveIDs: []string{v.Entries[0].ID, jointEntry.ID}, Weights: PreferenceWeights{SpreadDays: 10}}
	alternatives, err := s.Replan(ctx, h, c, query)
	if err != nil || len(alternatives.Items) != 3 || alternatives.Items[0].Metrics.ImbalanceMinutes != 60 || alternatives.Items[0].Metrics.Moved == 0 {
		t.Fatal(alternatives, err)
	}
	for _, proposal := range alternatives.Items {
		if len(proposal.Entries) != 2 {
			t.Fatal("incomplete joint proposal")
		}
		next := joint
		next.Entries = proposal.Entries
		if !check("", next).Report.Feasible {
			t.Fatal("invalid joint proposal")
		}
	}
	if e = db.QueryRow("SELECT count(*) FROM calendar_weekly_plans WHERE center=$1", c).Scan(&plans); e != nil || plans != 0 {
		t.Fatal("joint search saved plan", plans, e)
	}
	for _, denied := range [][]byte{vh, sh} {
		if _, err = s.Replan(ctx, denied, c, query); !errors.Is(err, access.Denied) {
			t.Fatal("joint permission", err)
		}
	}
	if _, err = s.Replan(ctx, h, "school", query); !errors.Is(err, access.Denied) {
		t.Fatal("joint center", err)
	}
	invalidQuery := query
	invalidQuery.MoveIDs = []string{uid()}
	if _, err = s.Replan(ctx, h, c, invalidQuery); !errors.Is(err, Invalid) {
		t.Fatal("unknown movable", err)
	}
	invalidQuery = query
	invalidQuery.Weights = PreferenceWeights{}
	if _, err = s.Replan(ctx, h, c, invalidQuery); !errors.Is(err, Invalid) {
		t.Fatal("zero weights", err)
	}

	// Exact weekly-goal generation must explore the split into two 60-minute
	// lessons when a single allowed 120-minute block overlaps the pinned lesson.
	goalValue := v
	goalValue.Goals = []Goal{{OfferingID: off, Minutes: 180}}
	goalQuery := GoalQuery{PatternRevision: pattern.Revision, Value: goalValue, TemplateIDs: []string{v.Entries[0].ID}, Weights: GoalWeights{CompactDays: 1, SpreadDays: 1}}
	generated, err := s.GoalSuggestions(ctx, h, c, goalQuery)
	if err != nil || generated.Status != "available" || len(generated.Items) == 0 || generated.Coverage[0].RemainingMinutes != 120 {
		t.Fatal(generated, err)
	}
	for _, proposal := range generated.Items {
		if len(proposal.Entries) != 2 || proposal.AddedMinutes != 120 {
			t.Fatal("duration alternatives not explored", proposal)
		}
		complete := goalValue
		complete.Entries = append(append([]Entry{}, v.Entries...), proposal.Entries...)
		if !check("", complete).Report.Feasible {
			t.Fatal("invalid generated lesson")
		}
		for _, entry := range proposal.Entries {
			if entry.ID == v.Entries[0].ID || entry.Note != "" || entry.ClassID != cl || entry.SpaceID != room || entry.LessonKind != "theory" {
				t.Fatal("template or identity changed", entry)
			}
		}
	}
	if e = db.QueryRow("SELECT count(*) FROM calendar_weekly_plans WHERE center=$1", c).Scan(&plans); e != nil || plans != 0 {
		t.Fatal("goal query saved plan", plans, e)
	}
	for _, denied := range [][]byte{vh, sh} {
		if _, err = s.GoalSuggestions(ctx, denied, c, goalQuery); !errors.Is(err, access.Denied) {
			t.Fatal("goal permission", err)
		}
	}
	if _, err = s.GoalSuggestions(ctx, h, "school", goalQuery); !errors.Is(err, access.Denied) {
		t.Fatal("goal center", err)
	}
	staleGoal := goalQuery
	staleGoal.PatternRevision++
	if _, err = s.GoalSuggestions(ctx, h, c, staleGoal); !errors.Is(err, Conflict) {
		t.Fatal("stale bell snapshot", err)
	}
	badGoal := goalQuery
	badGoal.TemplateIDs = []string{uid()}
	if _, err = s.GoalSuggestions(ctx, h, c, badGoal); !errors.Is(err, Invalid) {
		t.Fatal("missing template", err)
	}

	// Multi-bell teaching excludes the explicit break from teaching load.
	multi := v
	multi.Entries = append([]Entry(nil), v.Entries...)
	multi.Entries[0].SlotIDs = []string{sat, second}
	d := check("", multi)
	if !d.Report.Feasible || d.Report.Progress[0].WeeklyMinutes != 120 {
		t.Fatal(d.Report)
	}
	// Saturday's availability uses the same Saturday=0 contract as teacher profiles.
	exec("UPDATE education_instructors SET availability='[{\"day\":0,\"start\":480,\"end\":1080}]' WHERE center=$1 AND id=$2", c, instructor)
	if !check("", v).Report.Feasible {
		t.Fatal("Saturday mapping")
	}
	saturdayOnly, err := s.Suggest(ctx, h, c, SuggestionQuery{Value: v, Entry: v.Entries[0]})
	if err != nil || len(saturdayOnly.Items) != 2 {
		t.Fatal("availability suggestion", saturdayOnly, err)
	}
	for _, item := range saturdayOnly.Items {
		if item.Weekday != 6 {
			t.Fatal("unavailable teacher suggested")
		}
	}

	other := v
	other.Entries = append([]Entry(nil), v.Entries...)
	other.Entries[0].SlotIDs = []string{sun}
	if !has(check("", other), "instructor.unavailable") {
		t.Fatal("Sunday mapping")
	}
	notEnough, err := s.GoalSuggestions(ctx, h, c, goalQuery)
	if err != nil || notEnough.Status != "no_complete_proposal" || len(notEnough.Items) != 0 {
		t.Fatal("partial goal proposal", notEnough, err)
	}

	exec("UPDATE education_instructors SET availability=$3 WHERE center=$1 AND id=$2", c, instructor, string(raw))
	overlap := v
	overlap.Entries = append([]Entry(nil), v.Entries...)
	x := v.Entries[0]
	x.ID = uid()
	overlap.Entries = append(overlap.Entries, x)
	for _, code := range []string{"overlap.class", "overlap.space", "overlap.instructor"} {
		if !has(check("", overlap), code) {
			t.Fatal(code)
		}
	}
	cmd := Command{RequestID: uid(), Reason: "ثبت", Value: v}
	var wg sync.WaitGroup
	results := make(chan Detail, 2)
	errs := make(chan error, 2)
	for range 2 {
		wg.Add(1)
		go func() { defer wg.Done(); d, e := s.Save(ctx, h, c, "", cmd); results <- d; errs <- e }()
	}
	wg.Wait()
	close(results)
	close(errs)
	for e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	var saved Detail
	for d := range results {
		if saved.Record.ID != "" && saved.Record.ID != d.Record.ID {
			t.Fatal("duplicate plan")
		}
		saved = d
	}
	id := saved.Record.ID
	for _, kind := range []string{"years", "patterns", "classes", "offerings", "spaces", "instructors"} {
		options, e := s.Options(ctx, vh, c, kind, Query{YearID: year, PatternID: pattern.ID, PeriodID: period, ClassID: cl, OfferingID: off})
		if e != nil || len(options.Items) == 0 {
			t.Fatal(kind, options, e)
		}
	}
	list, e := s.List(ctx, vh, c, Query{YearID: year})
	if e != nil || list.Total != 1 {
		t.Fatal(list, e)
	}
	if _, e = s.Save(ctx, vh, c, "", Command{RequestID: uid(), Reason: "deny", Value: v}); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, sh, c, id); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, h, "academy", id); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	v.Title = "اصلاح"
	updated, e := s.Save(ctx, h, c, id, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "اصلاح عنوان", Value: v})
	if e != nil || updated.Record.Revision != 2 {
		t.Fatal(updated, e)
	}
	if _, e = s.Save(ctx, h, c, id, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "قدیمی", Value: v}); !errors.Is(e, Conflict) {
		t.Fatal(e)
	}
	replay, e := s.Save(ctx, h, c, "", cmd)
	if e != nil || replay.Record.Title != v.Title {
		t.Fatal(replay, e)
	}
	// Changing the source bells must never rewrite the plan's pinned snapshot.
	pinput := pattern.Input
	pinput.Title = "عنوان جدید"
	_, e = bells.Save(ctx, h, c, pattern.ID, timetable.Command{RequestID: uid(), ExpectedRevision: 1, Reason: "تغییر الگو", Value: pinput})
	if e != nil {
		t.Fatal(e)
	}
	read, e := s.Read(ctx, h, c, id)
	if e != nil || read.Record.Pattern.Revision != 1 || read.Record.Pattern.Title != pattern.Title {
		t.Fatal(read, e)
	}
	history, e := s.History(ctx, vh, c, id, 1)
	if e != nil || history.Total != 2 || history.Items[0].Before.Title != "برنامه" {
		t.Fatal(history, e)
	}
	del := deletion.Service{DB: db}
	preview, e := del.Preview(ctx, h, c, "weekly-plans", id, "delete")
	if e != nil || !preview.Allowed {
		t.Fatal(preview, e)
	}
	if e = del.Apply(ctx, h, c, "weekly-plans", id, "delete", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	preview, e = del.Preview(ctx, h, c, "weekly-plans", id, "restore")
	if e != nil || !preview.Allowed {
		t.Fatal(preview, e)
	}
	if e = del.Apply(ctx, h, c, "weekly-plans", id, "restore", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	read, e = s.Read(ctx, h, c, id)
	if e != nil || read.Record.Active {
		t.Fatal(read, e)
	}
}
