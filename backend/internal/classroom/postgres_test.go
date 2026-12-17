package classroom

import (
	"arezo/internal/access"
	"arezo/internal/guardians"
	"arezo/internal/reports"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestLearningLifecycle(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated postgres")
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
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	c := "learning-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'میزکار درس','',99)", c)
	users := []string{c + "-admin", c + "-teacher", c + "-student", c + "-outsider"}
	roles := []string{"admin", "teacher", "student", "student"}
	ids := []int64{}
	hashes := [][]byte{}
	for i, user := range users {
		var id int64
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id", user).Scan(&id); e != nil {
			t.Fatal(e)
		}
		ids = append(ids, id)
		exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,$3)", id, c, roles[i])
		h := sha256.Sum256([]byte(uid()))
		hashes = append(hashes, h[:])
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')", h[:], id, c)
	}
	admin, teacher, student, outsider := hashes[0], hashes[1], hashes[2], hashes[3]
	year, period, track, grade, course, cl, kind, space, off, instructor, enrollment, member := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	zone, _ := time.LoadLocation("Asia/Tehran")
	today := time.Now().In(zone).Format("2006-01-02")
	end := time.Now().In(zone).AddDate(1, 0, 0).Format("2006-01-02")
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال میزکار',$3,$4,60)", c, year, today, end)
	exec("INSERT INTO education_catalog(center,id,kind,code,title,branch) VALUES($1,$2,'track','track','رشته فنی','technical'),($1,$3,'grade','grade','پایه','general')", c, track, grade)
	exec(`INSERT INTO education_catalog(center,id,kind,code,title,branch,course_type,track_id,modules) VALUES($1,$2,'course','course','درس پودمانی','technical','modular',$3,'["پودمان اول","پودمان دوم","پودمان سوم","پودمان چهارم","پودمان پنجم"]')`, c, course, track)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره',$4,$5)", c, period, year, today, end)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'class','کلاس میزکار',30)", c, cl, year, track, grade)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','space','کلاس')", c, kind)
	exec("INSERT INTO education_spaces(center,id,kind_id,code,title,capacity) VALUES($1,$2,$3,'room','اتاق',30)", c, space, kind)
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائهٔ میزکار',30,1200,0,ARRAY[60],$7,$8)", c, off, year, period, cl, course, kind, space)
	exec("INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability) VALUES($1,$2,$3,$4,120,600,'[]')", c, instructor, year, ids[1])
	exec("INSERT INTO education_offering_instructors VALUES($1,$2,$3,$4)", c, off, year, instructor)
	exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'PRIVATE ENROLLMENT')", c, enrollment, year, ids[2], track, grade, today, end)
	exec("INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7)", c, member, year, enrollment, cl, today, end)
	exec("INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7)", c, year, enrollment, member, off, today, end)
	s := Service{Repository: Postgres{DB: db}}
	if list, e := s.Courses(ctx, teacher, c, "", 1); e != nil || list.Total != 1 || !list.Items[0].Staff {
		t.Fatal(list, e)
	}
	if list, e := s.Courses(ctx, outsider, c, "", 1); e != nil || list.Total != 0 {
		t.Fatal(list, e)
	}
	input := ActivityInput{Title: "تمرین پودمان", Body: "راهنمای تمرین", Kind: "assignment", ModuleIndex: 3, OpensAt: today + "T00:00", DueAt: time.Now().In(zone).AddDate(0, 0, 2).Format("2006-01-02") + "T23:59", MaxScore: 2000, Weight: 2, FileIDs: []string{}}
	create := Command{RequestID: uid(), Action: "save", Value: input}
	saved, e := s.Save(ctx, teacher, c, off, "", create)
	if e != nil {
		t.Fatal(e)
	}
	repeated, e := s.Save(ctx, teacher, c, off, "", create)
	if e != nil || repeated.ID != saved.ID {
		t.Fatal(repeated, e)
	}
	if _, e = s.Detail(ctx, student, c, saved.ID, "", 1, 1); !errors.Is(e, access.Denied) {
		t.Fatal("draft exposure", e)
	}
	file, e := s.Upload(ctx, teacher, c, saved.ID, "راهنما.txt", []byte("teacher instructions"))
	if e != nil {
		t.Fatal(e)
	}
	if _, _, e = s.Download(ctx, outsider, c, file.ID); !errors.Is(e, access.Denied) {
		t.Fatal("file exposure", e)
	}
	input.FileIDs = []string{file.ID}
	saved, e = s.Save(ctx, teacher, c, off, saved.ID, Command{RequestID: uid(), Action: "save", ExpectedRevision: 1, Value: input})
	if e != nil {
		t.Fatal(e)
	}
	saved, e = s.Save(ctx, teacher, c, off, saved.ID, Command{RequestID: uid(), Action: "publish", ExpectedRevision: 2, Reason: "انتشار برای درس"})
	if e != nil || saved.Revision != 3 {
		t.Fatal(saved, e)
	}
	detail, e := s.Detail(ctx, student, c, saved.ID, "", 1, 1)
	if e != nil || len(detail.Learners.Items) != 1 || len(detail.Events.Items) != 0 || detail.Activity.Students != 0 || detail.Learners.Items[0].AccountID != ids[2] {
		t.Fatal(detail, e)
	}
	raw, _ := json.Marshal(detail)
	if strings.Contains(string(raw), "PRIVATE ENROLLMENT") {
		t.Fatal("private note exposed")
	}
	if _, _, e = s.Download(ctx, student, c, file.ID); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Save(ctx, teacher, c, off, saved.ID, Command{RequestID: uid(), Action: "save", ExpectedRevision: 3, Value: input}); e == nil {
		t.Fatal("published content changed")
	}
	if _, e = db.Exec("UPDATE education_catalog SET modules='[\"a\",\"b\",\"c\",\"d\",\"e\"]' WHERE center=$1 AND id=$2", c, course); e == nil {
		t.Fatal("published modules changed")
	}
	extended := input
	extended.DueAt = time.Now().In(zone).AddDate(0, 0, 3).Format("2006-01-02") + "T23:59"
	if _, e = s.Save(ctx, teacher, c, off, saved.ID, Command{RequestID: uid(), ExpectedRevision: 3, Action: "extend", Reason: "تمدید بدون حذف تحویل", Value: extended}); e != nil {
		t.Fatal(e)
	}
	ownFile, e := s.Upload(ctx, student, c, saved.ID, "تحویل.txt", []byte("student submission"))
	if e != nil {
		t.Fatal(e)
	}
	if _, _, e = s.Download(ctx, teacher, c, ownFile.ID); !errors.Is(e, access.Denied) {
		t.Fatal("unsubmitted private file exposed", e)
	}
	turnin := SubmitCommand{RequestID: uid(), Body: "نسخه اول", FileIDs: []string{ownFile.ID}}
	submitted, e := s.Submit(ctx, student, c, saved.ID, turnin)
	if e != nil || submitted.Revision != 1 {
		t.Fatal(submitted, e)
	}
	if r, e := s.Submit(ctx, student, c, saved.ID, turnin); e != nil || r.Revision != 1 {
		t.Fatal(r, e)
	}
	if _, e = s.Work(ctx, student, c, saved.ID, ids[3], 1, 1); !errors.Is(e, access.Denied) {
		t.Fatal("other learner work", e)
	}
	draft := ReviewCommand{RequestID: uid(), Action: "grade", SubmissionVersion: 1, Status: "scored", Score: 1500, Feedback: "SECRET DRAFT"}
	if _, e = s.Review(ctx, teacher, c, saved.ID, ids[2], draft); e != nil {
		t.Fatal(e)
	}
	own, e := s.Work(ctx, student, c, saved.ID, 0, 1, 1)
	if e != nil || own.Learner.Review != nil || own.Learner.PublishedReview != nil || own.Reviews.Total != 0 {
		t.Fatal(own, e)
	}
	raw, _ = json.Marshal(own)
	if strings.Contains(string(raw), "SECRET DRAFT") {
		t.Fatal("draft grade exposed")
	}
	pending, e := s.Board(ctx, student, c, off, 3, "", 1)
	if e != nil || pending.Total != 1 || pending.Items[0].WeightedScore != nil || pending.Items[0].Pending != 1 {
		t.Fatal("pending is not zero", pending, e)
	}
	turnin = SubmitCommand{RequestID: uid(), ExpectedVersion: 1, Body: "نسخه دوم", FileIDs: []string{ownFile.ID}}
	if _, e = s.Submit(ctx, student, c, saved.ID, turnin); e != nil {
		t.Fatal(e)
	}
	release := ReviewCommand{RequestID: uid(), ExpectedRevision: 1, SubmissionVersion: 2, Action: "release", Reason: "انتشار"}
	if _, e = s.Review(ctx, teacher, c, saved.ID, ids[2], release); e == nil {
		t.Fatal("stale submission graded")
	}
	draft.RequestID = uid()
	draft.ExpectedRevision = 1
	draft.SubmissionVersion = 2
	draft.Score = 0
	draft.Reason = "بازبینی نسخه دوم"
	draft.Feedback = "نمرهٔ صفر واقعی"
	if _, e = s.Review(ctx, teacher, c, saved.ID, ids[2], draft); e != nil {
		t.Fatal(e)
	}
	release.RequestID = uid()
	release.ExpectedRevision = 2
	if _, e = s.Review(ctx, teacher, c, saved.ID, ids[2], release); e != nil {
		t.Fatal(e)
	}
	own, e = s.Work(ctx, student, c, saved.ID, 0, 1, 1)
	if e != nil || own.Learner.PublishedReview == nil || own.Learner.PublishedReview.Score != 0 || own.Reviews.Total != 1 {
		t.Fatal(own, e)
	}
	board, e := s.Board(ctx, student, c, off, 3, "", 1)
	if e != nil || board.Total != 1 || board.Items[0].WeightedScore == nil || *board.Items[0].WeightedScore != 0 || board.Items[0].Pending != 0 {
		t.Fatal(board, e)
	}
	turnin.RequestID = uid()
	turnin.ExpectedVersion = 2
	if _, e = s.Submit(ctx, student, c, saved.ID, turnin); e == nil {
		t.Fatal("released work overwritten")
	}
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		v := draft
		v.RequestID = uid()
		v.ExpectedRevision = 2
		v.Score = 100 + i
		wg.Add(1)
		go func() { defer wg.Done(); _, e := s.Review(ctx, teacher, c, saved.ID, ids[2], v); results <- e }()
	}
	wg.Wait()
	close(results)
	count := 0
	for e := range results {
		if e == nil {
			count++
		} else if !errors.Is(e, Conflict) {
			t.Fatal(e)
		}
	}
	if count != 1 {
		t.Fatal(count)
	}
	own, e = s.Work(ctx, student, c, saved.ID, 0, 1, 1)
	if e != nil || own.Learner.PublishedReview.Score != 0 {
		t.Fatal("draft erased old release", own, e)
	}
	testPersonalReports(t, db, c, users, hashes, today, end, off, saved.ID, uid)
	if _, e = db.Exec("DELETE FROM learning_submissions WHERE center=$1", c); e == nil {
		t.Fatal("submission history erased")
	}
	if _, e = s.Save(ctx, admin, c, off, saved.ID, Command{RequestID: uid(), ExpectedRevision: 4, Action: "cancel", Reason: "لغو با حفظ سابقه"}); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Work(ctx, student, c, saved.ID, 0, 1, 1); e != nil {
		t.Fatal("cancelled history lost", e)
	}
	if b, e := s.Board(ctx, student, c, off, 3, "", 1); e != nil || b.Total != 0 {
		t.Fatal(b, e)
	}
	archived, e := s.Save(ctx, teacher, c, off, "", Command{RequestID: uid(), Action: "save", Value: input})
	if e == nil {
		t.Fatal("foreign attachment accepted on new activity", archived)
	}
	input.FileIDs = []string{}
	archived, e = s.Save(ctx, teacher, c, off, "", Command{RequestID: uid(), Action: "save", Value: input})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.Save(ctx, teacher, c, off, archived.ID, Command{RequestID: uid(), ExpectedRevision: 1, Action: "delete", Reason: "حذف پیش‌نویس"}); e != nil {
		t.Fatal(e)
	}
	if a, e := s.Activities(ctx, teacher, c, off, "", "deleted", 1); e != nil || a.Total != 1 {
		t.Fatal(a, e)
	}
	if _, e = s.Save(ctx, teacher, c, off, archived.ID, Command{RequestID: uid(), ExpectedRevision: 2, Action: "restore", Reason: "بازیابی پیش‌نویس"}); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Detail(ctx, outsider, "school", saved.ID, "", 1, 1); e == nil {
		t.Fatal("cross-center read")
	}
	// Historical fixture: expired published tasks preserve their deadline policy.
	expired := func(allow bool) string {
		t.Helper()
		id := uid()
		exec(`INSERT INTO learning_activities(center,id,offering_id,title,body,kind,module_index,module_title,opens_at,due_at,audience_on,timezone,max_score,weight,allow_late,actor_id) SELECT center,$3,offering_id,'موعد گذشته','',kind,module_index,module_title,now()-interval '2 days',now()-interval '1 day',current_date-2,timezone,max_score,weight,$4,actor_id FROM learning_activities WHERE center=$1 AND id::text=$2`, c, saved.ID, id, allow)
		exec("INSERT INTO learning_audience SELECT center,$3,account_id,student_name FROM learning_audience WHERE center=$1 AND activity_id::text=$2", c, saved.ID, id)
		exec("UPDATE learning_activities SET state='published',revision=2 WHERE center=$1 AND id=$2", c, id)
		return id
	}
	lateID := expired(false)
	if _, e = s.Submit(ctx, student, c, lateID, SubmitCommand{RequestID: uid(), Body: "موعد گذشته"}); e == nil {
		t.Fatal("closed deadline accepted")
	}
	lateID = expired(true)
	if _, e = s.Submit(ctx, student, c, lateID, SubmitCommand{RequestID: uid(), Body: "تحویل مجاز دیرهنگام"}); e != nil {
		t.Fatal(e)
	}
	late, e := s.Work(ctx, student, c, lateID, 0, 1, 1)
	if e != nil || !late.Submissions.Items[0].Late {
		t.Fatal(late, e)
	}
	future := input
	future.Title = "فعالیت آینده"
	future.OpensAt = time.Now().In(zone).AddDate(0, 0, 1).Format("2006-01-02") + "T00:00"
	hidden, e := s.Save(ctx, teacher, c, off, "", Command{RequestID: uid(), Action: "save", Value: future})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.Save(ctx, teacher, c, off, hidden.ID, Command{RequestID: uid(), ExpectedRevision: 1, Action: "publish", Reason: "برنامه‌ریزی آینده"}); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Detail(ctx, student, c, hidden.ID, "", 1, 1); !errors.Is(e, access.Denied) {
		t.Fatal("future activity exposed", e)
	}
	t.Run("register atomic batches and receipts", func(t *testing.T) {
		// Both published audiences are fixed snapshots. One submitted assignment
		// receives a real zero; the other is explicitly exempt without submission.
		second := expired(true)
		batch := BatchReviewCommand{RequestID: uid(), Action: "grade", Marks: []ReviewMark{
			{ActivityID: lateID, AccountID: ids[2], SubmissionVersion: 1, Status: "scored", Score: 0, Feedback: "بازخورد محفوظ"},
			{ActivityID: second, AccountID: ids[2], Status: "scored", Score: 9999},
		}}
		if _, err := s.BatchReview(ctx, teacher, c, off, batch); err == nil {
			t.Fatal("invalid second mark accepted")
		}
		v, err := s.Work(ctx, teacher, c, lateID, ids[2], 1, 1)
		if err != nil || v.Learner.Review != nil {
			t.Fatal("partial batch committed", v, err)
		}
		batch.Marks[1].Status = "exempt"
		batch.Marks[1].Score = 0
		if _, err = s.BatchReview(ctx, outsider, c, off, batch); !errors.Is(err, access.Denied) {
			t.Fatal("student wrote register", err)
		}
		if _, err = s.BatchReview(ctx, teacher, "school", off, batch); err == nil {
			t.Fatal("cross-center batch accepted")
		}
		if _, err = s.BatchReview(ctx, teacher, c, uid(), batch); err == nil {
			t.Fatal("wrong course accepted")
		}
		out, err := s.BatchReview(ctx, teacher, c, off, batch)
		if err != nil || out.Revision != 2 {
			t.Fatal(out, err)
		}
		if again, err := s.BatchReview(ctx, teacher, c, off, batch); err != nil || again != out {
			t.Fatal("receipt retry", again, err)
		}
		v, err = s.Work(ctx, teacher, c, lateID, ids[2], 1, 1)
		if err != nil || v.Reviews.Total != 1 || v.Learner.Review.Score != 0 || v.Learner.PublishedReview != nil || v.Learner.Review.Feedback != "بازخورد محفوظ" {
			t.Fatal("draft/zero semantics", v, err)
		}
		stale := batch
		stale.RequestID = uid()
		stale.Reason = "نسخهٔ قدیمی"
		if _, err = s.BatchReview(ctx, teacher, c, off, stale); !errors.Is(err, Conflict) {
			t.Fatal("stale version", err)
		}
		changedReceipt := batch
		changedReceipt.Action = "release"
		changedReceipt.Reason = "تغییر محتوای رسید"
		if _, err = s.BatchReview(ctx, teacher, c, off, changedReceipt); !errors.Is(err, Conflict) {
			t.Fatal("reused receipt changed payload", err)
		}
		publication := batch
		publication.RequestID = uid()
		publication.Action = "release"
		publication.Reason = "انتشار دفتر"
		for i := range publication.Marks {
			publication.Marks[i].ExpectedRevision = 1
		}
		publication.Marks[1].ExpectedRevision = 0
		if _, err = s.BatchReview(ctx, teacher, c, off, publication); !errors.Is(err, Conflict) {
			t.Fatal("partial release", err)
		}
		v, err = s.Work(ctx, student, c, lateID, 0, 1, 1)
		if err != nil || v.Learner.PublishedReview != nil {
			t.Fatal("failed release leaked", v, err)
		}
		publication.Marks[1].ExpectedRevision = 1
		if _, err = s.BatchReview(ctx, teacher, c, off, publication); err != nil {
			t.Fatal(err)
		}
		v, err = s.Work(ctx, student, c, lateID, 0, 1, 1)
		if err != nil || v.Learner.PublishedReview == nil || v.Learner.PublishedReview.Score != 0 {
			t.Fatal("released zero", v, err)
		}
		// Two open registers cannot overwrite each other's changes.
		var wg sync.WaitGroup
		results := make(chan error, 2)
		for i := 0; i < 2; i++ {
			cmd := BatchReviewCommand{RequestID: uid(), Action: "grade", Reason: "اصلاح هم‌زمان دفتر", Marks: []ReviewMark{{ActivityID: lateID, AccountID: ids[2], ExpectedRevision: 1, SubmissionVersion: 1, Status: "scored", Score: 700 + i}}}
			wg.Add(1)
			go func() { defer wg.Done(); _, err := s.BatchReview(ctx, teacher, c, off, cmd); results <- err }()
		}
		wg.Wait()
		close(results)
		ok, conflicts := 0, 0
		for err := range results {
			if err == nil {
				ok++
			} else if errors.Is(err, Conflict) {
				conflicts++
			} else {
				t.Fatal(err)
			}
		}
		if ok != 1 || conflicts != 1 {
			t.Fatal("concurrent batches", ok, conflicts)
		}
		v, err = s.Work(ctx, teacher, c, lateID, ids[2], 1, 1)
		if err != nil || v.Learner.Review.Revision != 2 || v.Learner.PublishedReview.Revision != 1 {
			t.Fatal("published history preserved", v, err)
		}
	})

}

func testPersonalReports(t *testing.T, db *sql.DB, c string, users []string, hashes [][]byte, today, end, off, activity string, uid func() string) {
	t.Helper()
	ctx := context.Background()
	r := reports.Service{Repository: reports.Postgres{DB: db}}
	q := reports.Query{StartsOn: today, EndsOn: today, Page: 1}
	for _, h := range hashes[:3] {
		v, e := r.Learning(ctx, h, c, users[2], false, q)
		if e != nil || v.Rows.Total != 1 || v.Summary.Scored != 1 || v.Rows.Items[0].Score == nil || *v.Rows.Items[0].Score != 0 {
			t.Fatal("released report", v, e)
		}
		raw, _ := json.Marshal(v)
		if strings.Contains(string(raw), "SECRET DRAFT") || strings.Contains(string(raw), "نسخه دوم") || strings.Contains(string(raw), "fileIds") {
			t.Fatal("private work leaked", string(raw))
		}
	}
	if _, e := r.Learning(ctx, hashes[3], c, users[2], false, q); !errors.Is(e, access.Denied) {
		t.Fatal("peer report", e)
	}
	if _, e := r.Learning(ctx, hashes[0], c, users[2], true, q); !errors.Is(e, access.Denied) {
		t.Fatal("admin bypassed family link", e)
	}
	courses, e := r.Courses(ctx, hashes[2], c, users[2], false, q, 1)
	if e != nil || courses.Total != 1 || len(courses.Items[0].Modules) != 5 {
		t.Fatal(courses, e)
	}
	search := q
	search.Search = "NOT FOUND"
	courses, e = r.Courses(ctx, hashes[2], c, users[2], false, search, 1)
	if e != nil || courses.Total != 0 {
		t.Fatal("course search", courses, e)
	}
	picker, e := r.Students(ctx, hashes[1], c, users[2], 1)
	if e != nil || picker.Total != 1 {
		t.Fatal("teacher chooser", picker, e)
	}
	if _, e = r.Students(ctx, hashes[2], c, "", 1); !errors.Is(e, access.Denied) {
		t.Fatal("student chooser", e)
	}
	oq := reports.OverviewQuery{StartsOn: today, EndsOn: today, OfferingID: off, Module: 3, Page: 1}
	for _, h := range hashes[:2] {
		v, err := r.LearningOverview(ctx, h, c, oq, false)
		if err != nil || v.Students != 1 || v.Activities != 1 || v.Summary.Scored != 1 || v.ScoredStudents != 1 || v.Rows.Total != 1 || v.Labels.Offering == "" || v.Labels.Module == "" {
			t.Fatal("learning overview", v, err)
		}
		for _, kind := range []string{"years", "classes", "courses"} {
			options, err := r.LearningOverviewOptions(ctx, h, c, kind, oq)
			if err != nil || options.Total != 1 {
				t.Fatal("learning picker", kind, options, err)
			}
		}
	}
	if _, err := r.LearningOverview(ctx, hashes[2], c, oq, false); !errors.Is(err, access.Denied) {
		t.Fatal("student accessed learning overview", err)
	}
	exported, err := r.LearningOverview(ctx, hashes[0], c, oq, true)
	if err != nil || len(exported.Rows.Items) != exported.Rows.Total {
		t.Fatal("complete learning overview export", exported, err)
	}
	missing := oq
	missing.Focus = "missing"
	vOverview, err := r.LearningOverview(ctx, hashes[0], c, missing, false)
	if err != nil || vOverview.Rows.Total != 0 || vOverview.Summary.Scored != 1 {
		t.Fatal("learning focus changed summary", vOverview, err)
	}
	wrongModule := oq
	wrongModule.Module = 2
	vOverview, err = r.LearningOverview(ctx, hashes[0], c, wrongModule, false)
	if err != nil || vOverview.Rows.Total != 0 || vOverview.Labels.Offering != "" {
		t.Fatal("empty scope leaked labels", vOverview, err)
	}
	g := guardians.Service{Repository: guardians.Postgres{DB: db}}
	input := guardians.Input{Guardian: users[3], Student: users[2], Kind: "mother", StartsOn: today, EndsOn: end, Active: true, Scopes: guardians.Scopes{Enrollment: true}, Reason: "گزارش با اختیار صریح"}
	link, e := g.Save(ctx, hashes[0], c, "", guardians.Command{RequestID: uid(), Value: input})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = r.Learning(ctx, hashes[3], c, users[2], true, q); !errors.Is(e, access.Denied) {
		t.Fatal("old scopes gained learning", e)
	}
	input.Scopes = guardians.Scopes{Learning: true}
	link, e = g.Save(ctx, hashes[0], c, link.ID, guardians.Command{RequestID: uid(), ExpectedRevision: link.Revision, Value: input})
	if e != nil {
		t.Fatal(e)
	}
	v, e := r.Learning(ctx, hashes[3], c, users[2], true, q)
	if e != nil || v.Rows.Total != 1 || *v.Rows.Items[0].Score != 0 {
		t.Fatal("family released grade", v, e)
	}
	if _, e = r.Attendance(ctx, hashes[3], c, users[2], true, q); !errors.Is(e, access.Denied) {
		t.Fatal("separate attendance scope", e)
	}
	export := q
	export.Section = "learning"
	out, e := r.Export(ctx, hashes[3], c, users[2], true, export)
	if e != nil || out.Learning.Rows.Total != 1 || out.Attendance != nil {
		t.Fatal(out, e)
	}
	filtered := q
	filtered.Status = "missing"
	v, e = r.Learning(ctx, hashes[3], c, users[2], true, filtered)
	if e != nil || v.Rows.Total != 0 || v.Summary.Scored != 1 {
		t.Fatal("summary changed by row filter", v, e)
	}
	empty := q
	d, _ := time.Parse("2006-01-02", today)
	empty.StartsOn = d.AddDate(0, 0, -2).Format("2006-01-02")
	empty.EndsOn = d.AddDate(0, 0, -1).Format("2006-01-02")
	v, e = r.Learning(ctx, hashes[3], c, users[2], true, empty)
	if e != nil || v.Rows.Total != 0 {
		t.Fatal("date bounds", v, e)
	}
	input.Active = false
	_, e = g.Save(ctx, hashes[0], c, link.ID, guardians.Command{RequestID: uid(), ExpectedRevision: link.Revision, Value: input})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = r.Export(ctx, hashes[3], c, users[2], true, export); !errors.Is(e, access.Denied) {
		t.Fatal("revoked export", e)
	}
	if _, e = r.Courses(ctx, hashes[3], c, users[2], true, q, 1); !errors.Is(e, access.Denied) {
		t.Fatal("revoked course titles", e)
	}
}
