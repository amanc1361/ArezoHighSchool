package marking

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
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

func TestRegradePreviewApplyAndVersionPreservation(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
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
	marshal := func(v any) string {
		b, e := json.Marshal(v)
		if e != nil {
			t.Fatal(e)
		}
		return string(b)
	}
	c := "regrade-" + uid()
	exec("INSERT INTO centers VALUES($1,'بازتصحیح','','Asia/Tehran',99)", c)
	hashes := [][]byte{}
	ids := []int64{}
	for i, grants := range []string{"{}", "{answers.grade,results.publish,questions.keys,results.regrade}", "{questions.keys}", "{results.regrade}", "{answers.review}"} {
		var id int64
		name := "regrade-actor-" + uid()
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id", name).Scan(&id); e != nil {
			t.Fatal(e)
		}
		role := "teacher"
		if i == 0 {
			role = "student"
		}
		exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,$3,$4)", id, c, role, grants)
		h := sha256.Sum256([]byte(name))
		hashes = append(hashes, h[:])
		ids = append(ids, id)
		exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", h[:], id, c)
	}
	var formats []struct {
		Kind questiontype.Kind `json:"kind"`
		Body json.RawMessage   `json:"body"`
		Key  json.RawMessage   `json:"key"`
	}
	raw, e := os.ReadFile("../questions/testdata/formats.json")
	if e != nil {
		t.Fatal(e)
	}
	if e = json.Unmarshal(raw, &formats); e != nil {
		t.Fatal(e)
	}
	qs := []exams.Question{}
	keys := []json.RawMessage{}
	changes := []KeyChange{}
	changedKeys := []string{`{"correct":["a"]}`, `{"correct":["a"]}`, `{"correct":{"p":true}}`, `{"correct":{"a":false,"b":false}}`, `{"accepted":{"a":["NEW"],"b":["۱۲"]}}`, `{"accepted":{"p":["NEW"]}}`, "", "", "", `{"pairs":{"a":"x","b":"y"}}`}
	values := []string{`{"selected":["b"]}`, `{"selected":["a"]}`, `{"values":{"p":false}}`, `{"values":{"a":true,"b":false}}`, `{"values":{"a":"PRIVATE ANSWER","b":"۱۲"}}`, `{"values":{"p":"PRIVATE ANSWER"}}`, `{"text":"متن","fileIds":[]}`, `{"text":"فایل","fileIds":[]}`, `{"text":"اثر","fileIds":[]}`, `{"pairs":{"a":"y","b":"x"}}`}
	answers := map[string]json.RawMessage{}
	for i, f := range formats {
		q := exams.Question{ID: uid(), Version: 1, Kind: f.Kind, FormatVersion: 1, Prompt: "صورت " + string(f.Kind), Points100: 100, Body: f.Body, Choices: []string{}}
		qs = append(qs, q)
		keys = append(keys, f.Key)
		answers[q.ID] = json.RawMessage(values[i])
		if changedKeys[i] != "" {
			changes = append(changes, KeyChange{q.ID, json.RawMessage(changedKeys[i])})
		}
	}
	legacy := exams.Question{ID: uid(), Version: 1, Prompt: "قدیمی", Points100: 100, Choices: []string{"الف", "ب"}}
	qs = append(qs, legacy)
	keys = append(keys, nil)
	answers[legacy.ID] = json.RawMessage(`{"selected":["legacy-1"]}`)
	changes = append(changes, KeyChange{legacy.ID, json.RawMessage(`{"correct":["legacy-0"]}`)})
	imageID := uid()
	exec("INSERT INTO question_images(center,id,owner_id,mime,data) VALUES($1,$2,$3,'image/png',$4)", c, imageID, ids[1], []byte("private-image"))
	qs[0].ImageID = imageID
	exam := uid()
	var candidateName string
	if e = db.QueryRow("SELECT username FROM accounts WHERE id=$1", ids[0]).Scan(&candidateName); e != nil {
		t.Fatal(e)
	}
	content := exams.Content{Title: "آزمون بازتصحیح", Users: []string{candidateName}, Questions: []exams.Selection{}, Rules: &exams.Rules{ResultMode: "manual", Attempts: 5, Backtracking: true}}
	exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,$5,now(),now()-interval '1 hour',now()+interval '1 hour','Asia/Tehran')", c, exam, ids[1], marshal(content), marshal(exams.Scoring{Version: 1, Method: "penalty"}))
	for i, q := range qs {
		exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, q.ID, ids[1])
		var key any
		var old any
		if keys[i] != nil {
			key = string(keys[i])
			if q.Kind == questiontype.SingleChoice {
				old = 1
			}
		} else {
			old = 1
		}
		exec("INSERT INTO question_versions(center,question_id,version,content,structured_key,answer_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,$4,$5,$6,gen_random_uuid(),'x')", c, q.ID, marshal(q), key, old, ids[1])
		exec("INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,structured_key,answer_key) VALUES($1,$2,$3,$4,1,$5,$6,$7)", c, exam, i, q.ID, marshal(q), key, old)
	}
	qs[len(qs)-1] = normalizedQuestion(legacy)
	makeSheet := func(n int, submitted bool) (string, string) {
		t.Helper()
		attempt := uid()
		var receipt, reason, digest, at any
		if submitted {
			receipt = uid()
			reason = "manual"
			digest = "test"
			at = time.Now()
		}
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,$5,gen_random_uuid(),$6,$7,now()+interval '1 hour',$8,$9,$10,$11)", c, attempt, exam, ids[0], n, marshal(qs), marshal(answers), at, receipt, reason, digest)
		var sheet string
		if submitted {
			if e = db.QueryRow("SELECT id FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, attempt).Scan(&sheet); e != nil {
				t.Fatal(e)
			}
		}
		return attempt, sheet
	}
	attempt, first := makeSheet(1, true)
	_, second := makeSheet(2, true)
	_, _ = makeSheet(3, false)
	s := Store{DB: db}
	actor := hashes[1]
	for _, h := range [][]byte{hashes[0], hashes[2], hashes[3]} {
		if _, e = s.RegradeExam(ctx, h, c, exam); !errors.Is(e, access.Denied) {
			t.Fatal("requires both grants", e)
		}
	}
	if _, e = s.RegradeExam(ctx, actor, "academy", exam); !errors.Is(e, access.Denied) {
		t.Fatal("cross center", e)
	}
	typ, picture, e := s.RegradeImage(ctx, actor, c, exam, imageID)
	if e != nil || typ != "image/png" || string(picture) != "private-image" {
		t.Fatal("private snapshot image", e)
	}
	if _, _, e = s.RegradeImage(ctx, hashes[0], c, exam, imageID); !errors.Is(e, access.Denied) {
		t.Fatal("candidate key image", e)
	}
	if _, _, e = s.RegradeImage(ctx, actor, c, exam, uid()); !errors.Is(e, Missing) {
		t.Fatal("unrelated image", e)
	}
	sheet, e := s.Read(ctx, actor, c, first)
	if e != nil {
		t.Fatal(e)
	}
	for _, task := range sheet.Tasks {
		sheet, e = s.Assess(ctx, actor, c, first, task.Question.ID, Assessment{RequestID: uid(), ExpectedRevision: sheet.Revision, Scores: map[string]int{"p": 60}, Reason: "ارزیابی دستی", Feedback: "بازخورد حفظ شود"})
		if e != nil {
			t.Fatal(e)
		}
	}
	released, e := s.Publish(ctx, actor, c, first, Publication{RequestID: uid(), ExpectedRevision: sheet.Revision, Reason: "نسخهٔ اول"})
	if e != nil || released.Score100 == nil || *released.Score100 != 880 {
		t.Fatal("baseline", released, e)
	}
	in := RegradeRequest{RequestID: uid(), Reason: "اصلاح کلید با حفظ نسخه", Changes: changes}
	preview, e := s.RegradePreview(ctx, actor, c, exam, in)
	if e != nil {
		t.Fatal(e)
	}
	if preview.Total != 2 || preview.Unsubmitted != 1 || preview.Changed != 2 || !preview.CanApply {
		t.Fatal("cohort", preview)
	}
	for _, r := range preview.Rows {
		if r.SheetID == first && (r.Before100 == nil || *r.Before100 != 880 || r.After100 == nil || *r.After100 != 380 || r.Delta100 == nil || *r.Delta100 != -500) {
			t.Fatal("impact", r)
		}
		if r.SheetID == second && (r.After100 != nil || r.Pending != 3) {
			t.Fatal("pending is not zero", r)
		}
	}
	var initialized bool
	if e = db.QueryRow("SELECT initialized FROM marking_sheets WHERE center=$1 AND id=$2", c, second).Scan(&initialized); e != nil || initialized {
		t.Fatal("preview initialized grades", e)
	}
	again, e := s.RegradePreview(ctx, actor, c, exam, in)
	if e != nil || again.ID != preview.ID {
		t.Fatal("preview idempotency", e)
	}
	changed := in
	changed.Reason = "محتوای متفاوت"
	if _, e = s.RegradePreview(ctx, actor, c, exam, changed); !errors.Is(e, Conflict) {
		t.Fatal("request collision", e)
	}
	if _, e = s.RegradeBatch(ctx, hashes[2], c, preview.ID); !errors.Is(e, access.Denied) {
		t.Fatal("private preview", e)
	}
	if _, e = s.RegradeApply(ctx, actor, c, preview.ID, false); !errors.Is(e, Invalid) {
		t.Fatal("confirmation", e)
	}
	// Any new submitted sheet invalidates a frozen cohort; grade mutation does too.
	_, third := makeSheet(4, true)
	if _, e = s.RegradeApply(ctx, actor, c, preview.ID, true); !errors.Is(e, Conflict) {
		t.Fatal("new submitted sheet", e)
	}
	in.RequestID = uid()
	preview, e = s.RegradePreview(ctx, actor, c, exam, in)
	if e != nil {
		t.Fatal(e)
	}
	sheet, e = s.Assess(ctx, actor, c, first, qs[6].ID, Assessment{RequestID: uid(), ExpectedRevision: sheet.Revision, Scores: map[string]int{"p": 60}, Reason: "اصلاح دلیل", Feedback: "بازخورد تازه"})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.RegradeApply(ctx, actor, c, preview.ID, true); !errors.Is(e, Conflict) {
		t.Fatal("changed grade", e)
	}
	round, e := s.RequestReview(ctx, actor, c, first, qs[6].ID, Publication{RequestID: uid(), ExpectedRevision: sheet.Revision, Reason: "بررسی پیش از بازتصحیح"})
	if e != nil {
		t.Fatal(e)
	}
	in.RequestID = uid()
	blocked, e := s.RegradePreview(ctx, actor, c, exam, in)
	if e != nil || blocked.Blocked != 1 || blocked.CanApply {
		t.Fatal("open review preview", blocked, e)
	}
	if _, e = s.RegradeApply(ctx, actor, c, blocked.ID, true); !errors.Is(e, Pending) {
		t.Fatal("open review apply", e)
	}
	view, e := s.Review(ctx, hashes[4], c, round.ID)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.ReviewAssess(ctx, hashes[4], c, round.ID, Assessment{RequestID: uid(), ExpectedRevision: view.Revision, Scores: map[string]int{"p": 60}, Reason: "تأیید مستقل", Feedback: "بازخورد دوم"}, false); e != nil {
		t.Fatal(e)
	}
	in.RequestID = uid()
	preview, e = s.RegradePreview(ctx, actor, c, exam, in)
	if e != nil {
		t.Fatal(e)
	}
	expired := uid()
	exec("INSERT INTO marking_regrade_batches SELECT center,$1::text::uuid,exam_id,actor_id,gen_random_uuid(),base_version,fingerprint,roster_hash,reason,changes,jsonb_set(jsonb_set(preview,'{id}',to_jsonb($1::text)),'{expiresAt}',to_jsonb(now()-interval '1 second')),created_at,now()-interval '1 second',NULL,NULL FROM marking_regrade_batches WHERE center=$2 AND id=$3", expired, c, preview.ID)
	if _, e = s.RegradeApply(ctx, actor, c, expired, true); !errors.Is(e, Expired) {
		t.Fatal("expired", e)
	}
	// Concurrent acknowledgement retries must create exactly one key version.
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for n := 0; n < 2; n++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			v, e := s.RegradeApply(ctx, actor, c, preview.ID, true)
			if e == nil && (v.TargetVersion == nil || *v.TargetVersion != 1) {
				e = errors.New("wrong target version")
			}
			errs <- e
		}()
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		if e != nil {
			t.Fatal("concurrent apply", e)
		}
	}
	for _, id := range []string{first, second, third} {
		v, e := s.Read(ctx, actor, c, id)
		if e != nil || v.KeyVersion != 1 || !v.PublicationHeld {
			t.Fatal("publication hold", v, e)
		}
		if id == first {
			if v.Preview.Score100 == nil || *v.Preview.Score100 != 380 || v.Marks[6].Feedback != "بازخورد تازه" {
				t.Fatal("manual preservation", v)
			}
		}
	}
	_, late := makeSheet(5, true)
	lateSheet, e := s.Read(ctx, actor, c, late)
	if e != nil || lateSheet.KeyVersion != 1 || !lateSheet.PublicationHeld || lateSheet.Marks[0].Score100 == nil || *lateSheet.Marks[0].Score100 != 0 {
		t.Fatal("late submission uses current key", lateSheet, e)
	}
	var versions int
	if e = db.QueryRow("SELECT count(*) FROM marking_key_versions WHERE center=$1 AND exam_id=$2", c, exam).Scan(&versions); e != nil || versions != 1 {
		t.Fatal("duplicate versions", e)
	}
	historical, e := s.Candidate(ctx, hashes[0], c, attempt, 1)
	if e != nil || historical.Report == nil || historical.Report.Score100 == nil || *historical.Report.Score100 != 880 {
		t.Fatal("historical release", historical, e)
	}
	encoded := marshal(historical)
	if strings.Contains(encoded, "PRIVATE ANSWER") || strings.Contains(encoded, "PRIVATE GUIDE") {
		t.Fatal("key leak")
	}
	latest, e := s.Read(ctx, actor, c, first)
	if e != nil {
		t.Fatal(e)
	}
	release2, e := s.Publish(ctx, actor, c, first, Publication{RequestID: uid(), ExpectedRevision: latest.Revision, Reason: "انتشار صریح پس از بازتصحیح"})
	if e != nil || release2.Version != 2 || release2.KeyVersion != 1 || release2.Score100 == nil || *release2.Score100 != 380 {
		t.Fatal("new release", release2, e)
	}
	for _, keyVersion := range []int{0, 1} {
		var preserved int
		if err := db.QueryRow("SELECT count(*) FROM marking_release_rubrics z JOIN marking_releases r ON r.center=z.center AND r.sheet_id=z.sheet_id AND r.version=z.release_version WHERE z.center=$1 AND z.sheet_id=$2 AND coalesce((r.payload->>'keyVersion')::int,0)=$3 AND (z.criteria->0->>'score100')::int=60", c, first, keyVersion).Scan(&preserved); err != nil || preserved != 3 {
			t.Fatal("rubric evidence across key versions", keyVersion, preserved, err)
		}
	}
	if _, e = db.Exec("UPDATE marking_key_versions SET overrides='{}' WHERE center=$1", c); e == nil {
		t.Fatal("mutable key history")
	}
	if _, e = db.Exec("DELETE FROM marking_regrade_rows WHERE center=$1", c); e == nil {
		t.Fatal("mutable regrade rows")
	}
	if _, e = db.Exec("UPDATE marking_regrade_batches SET reason='changed' WHERE center=$1", c); e == nil {
		t.Fatal("mutable previews")
	}
	in.RequestID = uid()
	if _, e = s.RegradePreview(ctx, actor, c, exam, in); !errors.Is(e, Conflict) {
		t.Fatal("obsolete key version", e)
	}
	exec("UPDATE memberships SET grants=ARRAY['questions.keys'] WHERE center=$1 AND account_id=$2", c, ids[1])
	if _, e = s.RegradeApply(ctx, actor, c, preview.ID, true); !errors.Is(e, access.Denied) {
		t.Fatal("revoked authority on retry", e)
	}
}
