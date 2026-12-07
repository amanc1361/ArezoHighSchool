package education_test

import (
	"arezo/internal/access"
	edu "arezo/internal/education"
	"arezo/internal/questions"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"
)

func TestEducationAndBankBoundary(t *testing.T) {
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
		if _, e = db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	uid := func() string {
		t.Helper()
		var id string
		if e = db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	c := "education-test-" + strconv.FormatInt(time.Now().UnixNano(), 10)
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز آموزش','',99)", c)
	exec("INSERT INTO accounts(username,display_name,password_hash) VALUES('education-manager-test','مدیر آموزش','unused'),('education-designer-test','طراح آموزش','unused'),('education-reader-test','مشاهده آموزش','unused') ON CONFLICT DO NOTHING")
	exec(`INSERT INTO memberships(account_id,center,role,grants) SELECT a.id,$1,'teacher',v.grants FROM (VALUES
 ('education-manager-test',ARRAY['education.manage','education.view','questions.design']),
 ('education-designer-test',ARRAY['questions.design']),('education-reader-test',ARRAY['education.view'])
 )v(username,grants) JOIN accounts a USING(username)`, c)
	session := func(user string) []byte {
		token := user + c
		h := sha256.Sum256([]byte(token))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,$3 FROM accounts WHERE username=$4", h[:], c, time.Now().Add(time.Hour), user)
		return h[:]
	}
	manager, designer, reader := session("education-manager-test"), session("education-designer-test"), session("education-reader-test")
	s := edu.Service{Repository: edu.Postgres{DB: db}}
	create := func(kind, title, parent string) edu.Catalog {
		t.Helper()
		value := edu.Catalog{Kind: kind, Code: uid(), Title: title, ParentID: parent, Active: true}
		if kind == "course" {
			db.QueryRow("SELECT id FROM education_catalog WHERE center=$1 AND kind='track' LIMIT 1", c).Scan(&value.TrackID)
		}
		v, e := s.SaveCatalog(ctx, manager, c, "", edu.Command[edu.Catalog]{RequestID: uid(), Value: value})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	track := create("track", "گرافیک", "")
	course := create("course", "طراحی پایه", "")
	topic := create("topic", "رنگ", course.ID)
	grade := create("grade", "دهم", "")

	technical, e := s.SaveCatalog(ctx, manager, c, "", edu.Command[edu.Catalog]{RequestID: uid(), Value: edu.Catalog{Kind: "track", Code: uid(), Title: "فنی", Branch: "technical", Active: true}})
	if e != nil {
		t.Fatal(e)
	}
	modular := edu.Catalog{Kind: "course", Code: uid(), Title: "درس پودمانی", TrackID: technical.ID, CourseType: "modular", Modules: []string{"اول", "دوم", "سوم", "چهارم", "پنجم"}, Active: true}
	savedModule, e := s.SaveCatalog(ctx, manager, c, "", edu.Command[edu.Catalog]{RequestID: uid(), Value: modular})
	if e != nil || len(savedModule.Modules) != 5 || savedModule.Branch != "technical" {
		t.Fatal("modular course", e)
	}
	modular.Code = uid()
	modular.Modules = modular.Modules[:4]
	if _, e = s.SaveCatalog(ctx, manager, c, "", edu.Command[edu.Catalog]{RequestID: uid(), Value: modular}); !errors.Is(e, edu.Invalid) {
		t.Fatal("four modules accepted", e)
	}
	modular.Modules = append(modular.Modules, "پنجم")
	modular.TrackID = track.ID
	if _, e = s.SaveCatalog(ctx, manager, c, "", edu.Command[edu.Catalog]{RequestID: uid(), Value: modular}); !errors.Is(e, edu.Invalid) {
		t.Fatal("general modular course accepted", e)
	}
	if _, e = s.SaveCatalog(ctx, reader, c, "", edu.Command[edu.Catalog]{RequestID: uid(), Value: edu.Catalog{Kind: "course", Code: "x", Title: "ممنوع", TrackID: track.ID, Active: true}}); !errors.Is(e, access.Denied) {
		t.Fatalf("reader write: %v", e)
	}
	if p, e := s.Catalog(ctx, designer, c, edu.Query{Kind: "course"}); e != nil || p.Total != 2 {
		t.Fatalf("designer course selector %v %+v", e, p)
	}
	if _, e = s.Years(ctx, designer, c, edu.Query{}); !errors.Is(e, access.Denied) {
		t.Fatalf("designer education admin %v", e)
	}
	if _, e = s.Catalog(ctx, manager, "school", edu.Query{Kind: "course"}); !errors.Is(e, access.Denied) {
		t.Fatalf("cross-center list %v", e)
	}
	makeYear := func(title, start, end string) edu.Year {
		t.Helper()
		v, e := s.SaveYear(ctx, manager, c, "", edu.Command[edu.Year]{RequestID: uid(), Value: edu.Year{Title: title, StartsOn: start, EndsOn: end, UnitMinutes: 45, Active: true, Periods: []edu.Period{{Title: "نیم‌سال", StartsOn: start, EndsOn: end}}}})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	first := makeYear("۱۴۰۵", "2026-09-23", "2027-06-22")
	next := makeYear("۱۴۰۶", "2027-09-23", "2028-06-22")
	cmd := edu.Command[edu.Curriculum]{RequestID: uid(), Value: edu.Curriculum{YearID: first.ID, CourseID: course.ID, TrackID: track.ID, GradeID: grade.ID, TheoryMinutes: 90, PracticalMinutes: 180, SessionMinutes: []int{45, 90}, Requirements: "کارگاه", Active: true}}
	var wg sync.WaitGroup
	var results [2]edu.Curriculum
	var errs [2]error
	for i := range results {
		wg.Add(1)
		go func(i int) { defer wg.Done(); results[i], errs[i] = s.SaveCurriculum(ctx, manager, c, "", cmd) }(i)
	}
	wg.Wait()
	for _, e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	if results[0].ID != results[1].ID {
		t.Fatal("duplicate creation")
	}
	original := results[0]
	forged := cmd
	forged.RequestID = uid()
	forged.Value.TrackID = course.ID
	if _, e = s.SaveCurriculum(ctx, manager, c, "", forged); e == nil {
		t.Fatal("course accepted as track")
	}
	changeUnit := first
	changeUnit.UnitMinutes = 60
	if _, e = s.SaveYear(ctx, manager, c, first.ID, edu.Command[edu.Year]{RequestID: uid(), ExpectedRevision: first.Revision, Value: changeUnit}); !errors.Is(e, edu.Conflict) {
		t.Fatalf("unit reinterpreted: %v", e)
	}
	preview, e := s.PreviewCopy(ctx, manager, c, first.ID, next.ID)
	if e != nil || len(preview.Items) != 1 || len(preview.Blockers) > 0 {
		t.Fatalf("copy preview: %+v %v", preview, e)
	}
	updated := original
	updated.PracticalMinutes = 270
	updated, e = s.SaveCurriculum(ctx, manager, c, original.ID, edu.Command[edu.Curriculum]{RequestID: uid(), ExpectedRevision: 1, Value: updated})
	if e != nil {
		t.Fatal(e)
	}
	copyCmd := edu.CopyCommand{RequestID: uid(), SourceID: first.ID, TargetID: next.ID, Token: preview.Token}
	if _, e = s.Copy(ctx, manager, c, copyCmd); !errors.Is(e, edu.Conflict) {
		t.Fatalf("stale preview accepted %v", e)
	}
	preview, e = s.PreviewCopy(ctx, manager, c, first.ID, next.ID)
	if e != nil {
		t.Fatal(e)
	}
	copyCmd.RequestID = uid()
	copyCmd.Token = preview.Token
	var copied [2]edu.CopyResult
	for i := range copied {
		wg.Add(1)
		go func(i int) { defer wg.Done(); copied[i], errs[i] = s.Copy(ctx, manager, c, copyCmd) }(i)
	}
	wg.Wait()
	for _, e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	if copied[0].Count != 1 || copied[1].Count != 1 {
		t.Fatal(copied)
	}
	destination, e := s.Curriculum(ctx, manager, c, edu.Query{YearID: next.ID})
	if e != nil || destination.Total != 1 || destination.Items[0].ID == original.ID || destination.Items[0].PracticalMinutes != 270 {
		t.Fatalf("copy identity/data: %+v %v", destination, e)
	}
	updated.PracticalMinutes = 360
	_, e = s.SaveCurriculum(ctx, manager, c, updated.ID, edu.Command[edu.Curriculum]{RequestID: uid(), ExpectedRevision: updated.Revision, Value: updated})
	if e != nil {
		t.Fatal(e)
	}
	destination, e = s.Curriculum(ctx, manager, c, edu.Query{YearID: next.ID})
	if e != nil || destination.Items[0].PracticalMinutes != 270 {
		t.Fatal("source edit affected destination")
	}
	if _, e = s.SaveCurriculum(ctx, manager, c, updated.ID, edu.Command[edu.Curriculum]{RequestID: uid(), ExpectedRevision: 1, Value: updated}); !errors.Is(e, edu.Conflict) {
		t.Fatal("stale curriculum save accepted", e)
	}
	blocked, e := s.PreviewCopy(ctx, manager, c, first.ID, next.ID)
	if e != nil || len(blocked.Blockers) == 0 {
		t.Fatal("nonempty destination not blocked", e)
	}
	// The bank owns immutable labels. Forged labels cannot override the educational definitions.
	bank := questions.Service{Repository: questions.Postgres{DB: db}}
	qc := questions.Command{RequestID: uid(), Content: questions.Content{CourseID: course.ID, TopicID: topic.ID, Subject: "نام جعلی", Topic: "مبحث جعلی", Prompt: "کدام رنگ؟", Choices: []string{"گرم", "سرد"}, Skill: "تشخیص", Difficulty: "easy", Points100: 100}}
	q, e := bank.Save(ctx, designer, c, "", qc)
	if e != nil || q.Content.Subject != course.Title || q.Content.Topic != "" {
		t.Fatalf("bank reference: %+v %v", q, e)
	}
	other := create("course", "عکاسی", "")
	qc.RequestID = uid()
	qc.Content.CourseID = "00000000-0000-0000-0000-000000000000"
	if _, e = bank.Save(ctx, designer, c, "", qc); !errors.Is(e, questions.Invalid) {
		t.Fatal("topic of other course accepted", e)
	}
	qc.Content.CourseID = course.ID
	archived := course
	archived.Active = false
	if _, e = s.SaveCatalog(ctx, manager, c, course.ID, edu.Command[edu.Catalog]{RequestID: uid(), ExpectedRevision: course.Revision, Value: archived}); e != nil {
		t.Fatal(e)
	}
	qc.RequestID = uid()
	if _, e = bank.Save(ctx, designer, c, "", qc); !errors.Is(e, questions.Invalid) {
		t.Fatal("archived course accepted", e)
	}
	old, e := bank.Read(ctx, designer, c, q.ID, 1)
	if e != nil || old.Content.Subject != course.Title {
		t.Fatal("old version lost", e)
	}

	// Historical unlinked content remains readable, but new revisions must explicitly map it.
	legacyID := uid()
	exec("INSERT INTO questions(center,id,author_id) SELECT $1,$2,id FROM accounts WHERE username='education-designer-test'", c, legacyID)
	exec(`INSERT INTO question_versions(center,question_id,version,content,answer_key,actor_id,request_id,fingerprint) SELECT $1,$2,1,'{"prompt":"قدیمی","choices":["الف","ب"],"subject":"نام قدیمی","topic":"متن قدیمی","skill":"شناخت","difficulty":"easy","points100":100}',0,id,$3,$4 FROM accounts WHERE username='education-designer-test'`, c, legacyID, uid(), []byte("legacy"))
	legacy, e := bank.Read(ctx, designer, c, legacyID, 1)
	if e != nil || legacy.Content.CourseID != "" || legacy.Content.Subject != "نام قدیمی" {
		t.Fatal("legacy version altered", e)
	}
	unmapped := questions.Command{RequestID: uid(), ExpectedVersion: 1, Content: legacy.Content}
	if _, e = bank.Save(ctx, designer, c, legacyID, unmapped); !errors.Is(e, questions.Invalid) {
		t.Fatal("unmapped new revision accepted", e)
	}
	otherTopic := create("topic", "لنز", other.ID)
	unmapped.RequestID = uid()
	unmapped.Content.CourseID = other.ID
	unmapped.Content.TopicID = otherTopic.ID
	mapped, e := bank.Save(ctx, designer, c, legacyID, unmapped)
	if e != nil || mapped.Version != 2 || mapped.Content.Subject != other.Title {
		t.Fatal("legacy mapping failed", e)
	}
	legacy, e = bank.Read(ctx, designer, c, legacyID, 1)
	if e != nil || legacy.Content.Subject != "نام قدیمی" {
		t.Fatal("mapping overwrote history", e)
	}
	for i := 0; i < 21; i++ {
		create("course", "درس صفحه‌بندی "+strconv.Itoa(i), "")
	}
	secondPage, e := s.Catalog(ctx, reader, c, edu.Query{Kind: "course", Search: "درس صفحه‌بندی", Page: 2})
	if e != nil || secondPage.Total != 21 || len(secondPage.Items) != 1 {
		t.Fatalf("pagination: %+v %v", secondPage, e)
	}
	exec("UPDATE memberships SET grants=ARRAY[]::text[] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username='education-reader-test')", c)
	if _, e = s.Years(ctx, reader, c, edu.Query{}); !errors.Is(e, access.Denied) {
		t.Fatal("revoked read still allowed", e)
	}
}
func TestYearDateValidation(t *testing.T) {
	v := edu.Year{Title: "سال", StartsOn: "2026-09-23", EndsOn: "2027-06-22", UnitMinutes: 45, Periods: []edu.Period{{Title: "اول", StartsOn: "2026-09-23", EndsOn: "2027-01-20"}}}
	if !edu.ValidYear(v) {
		t.Fatal("valid year rejected")
	}
	v.Periods[0].EndsOn = "2028-01-01"
	if edu.ValidYear(v) {
		t.Fatal("out-of-year period accepted")
	}
}
