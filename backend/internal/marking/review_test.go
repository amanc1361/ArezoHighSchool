package marking

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func testReviewAndAppeals(t *testing.T, db *sql.DB, c, id, attempt, qid, objective string, hashes [][]byte, names []string) {
	t.Helper()
	ctx := context.Background()
	s := Store{DB: db}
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
	reviewers := [][]byte{}
	for i := 0; i < 3; i++ {
		user := "independent-" + uid()
		var aid int64
		if e := db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id", user).Scan(&aid); e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,'teacher',ARRAY['answers.review'])", aid, c)
		h := sha256.Sum256([]byte(user))
		exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", h[:], aid, c)
		reviewers = append(reviewers, h[:])
	}
	// Grant the original grader review authority too, to prove self-review is still rejected.
	exec("UPDATE memberships SET grants=grants||ARRAY['answers.review'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, names[1])
	exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3 ON CONFLICT(token_hash) DO UPDATE SET expires_at=EXCLUDED.expires_at", hashes[1], c, names[1])
	before, e := s.Candidate(ctx, hashes[0], c, attempt, 0)
	if e != nil {
		t.Fatal(e)
	}
	sheet, e := s.Read(ctx, hashes[1], c, id)
	if e != nil {
		t.Fatal(e)
	}
	request := Publication{RequestID: uid(), ExpectedRevision: sheet.Revision, Reason: "بازبینی مستقل"}
	round, e := s.RequestReview(ctx, hashes[1], c, id, qid, request)
	if e != nil {
		t.Fatal(e)
	}
	again, e := s.RequestReview(ctx, hashes[1], c, id, qid, request)
	if e != nil || again.ID != round.ID {
		t.Fatal("request retry", e)
	}
	view, e := s.Review(ctx, reviewers[0], c, round.ID)
	if e != nil || !view.CanReview || view.Primary != nil || view.Secondary != nil {
		t.Fatal("blind review", e)
	}
	encoded, _ := json.Marshal(view)
	for _, secret := range []string{names[0], attempt, "primary_actors", "reviewer_id"} {
		if strings.Contains(string(encoded), secret) {
			t.Fatal("identity leak", secret)
		}
	}
	if _, e = s.Review(ctx, hashes[2], c, round.ID); !errors.Is(e, access.Denied) {
		t.Fatal("publisher reviewer", e)
	}
	second := Assessment{RequestID: uid(), ExpectedRevision: view.Revision, Scores: map[string]int{"p": 60}, Feedback: "بازخورد دوم", Reason: "بررسی مستقل"}
	if _, e = s.ReviewAssess(ctx, hashes[1], c, round.ID, second, false); !errors.Is(e, access.Denied) {
		t.Fatal("self review", e)
	}
	if _, e = s.Publish(ctx, hashes[2], c, id, Publication{RequestID: uid(), ExpectedRevision: view.Revision, Reason: "انتشار"}); !errors.Is(e, Pending) {
		t.Fatal("open review publication", e)
	}
	if _, e = s.Assess(ctx, hashes[1], c, id, qid, second); !errors.Is(e, Pending) {
		t.Fatal("changing frozen first mark", e)
	}
	conflict, e := s.ReviewAssess(ctx, reviewers[0], c, round.ID, second, false)
	if e != nil || conflict.State != "conflict" || conflict.Secondary.Score100 == nil || *conflict.Secondary.Score100 != 60 {
		t.Fatal("disagreement", conflict, e)
	}
	repeated, e := s.ReviewAssess(ctx, reviewers[0], c, round.ID, second, false)
	if e != nil || repeated.Revision != conflict.Revision {
		t.Fatal("second assessment retry", e)
	}
	final := Assessment{RequestID: uid(), ExpectedRevision: conflict.Revision, Scores: map[string]int{"p": 40}, Feedback: "جمع‌بندی اختلاف", Reason: "حل اختلاف توسط نفر سوم"}
	if _, e = s.ReviewAssess(ctx, reviewers[0], c, round.ID, final, true); !errors.Is(e, access.Denied) {
		t.Fatal("second reviewer resolved own disagreement", e)
	}
	if _, e = s.ReviewAssess(ctx, hashes[1], c, round.ID, final, true); !errors.Is(e, access.Denied) {
		t.Fatal("first grader resolved", e)
	}
	resolved, e := s.ReviewAssess(ctx, reviewers[1], c, round.ID, final, true)
	if e != nil || resolved.State != "resolved" || resolved.Final == nil || *resolved.Final.Score100 != 40 {
		t.Fatal("third decision", resolved, e)
	}
	old, e := s.Candidate(ctx, hashes[0], c, attempt, 0)
	if e != nil || *old.Report.Score100 != *before.Report.Score100 {
		t.Fatal("review silently changed published report", e)
	}
	pub, e := s.Publish(ctx, hashes[2], c, id, Publication{RequestID: uid(), ExpectedRevision: resolved.Revision, Reason: "انتشار حل اختلاف"})
	if e != nil {
		t.Fatal(e)
	}
	// A matching criterion vector confirms the first evaluation, preserving its feedback.
	next, e := s.RequestReview(ctx, hashes[1], c, id, qid, Publication{RequestID: uid(), ExpectedRevision: resolved.Revision, Reason: "تأیید نهایی"})
	if e != nil {
		t.Fatal(e)
	}
	matching, e := s.Review(ctx, reviewers[0], c, next.ID)
	if e != nil {
		t.Fatal(e)
	}
	confirmed, e := s.ReviewAssess(ctx, reviewers[0], c, next.ID, Assessment{RequestID: uid(), ExpectedRevision: matching.Revision, Scores: map[string]int{"p": 40}, Feedback: "یادداشت دوم", Reason: "تطبیق معیار"}, false)
	if e != nil || confirmed.State != "confirmed" {
		t.Fatal("matching review", e)
	}
	pub, e = s.Publish(ctx, hashes[2], c, id, Publication{RequestID: uid(), ExpectedRevision: confirmed.Revision, Reason: "انتشار تأیید"})
	if e != nil {
		t.Fatal(e)
	}
	appealCmd := AppealCommand{RequestID: uid(), Version: pub.Version, QuestionID: qid, Text: "به نمرهٔ معیار روش اعتراض دارم."}
	appeal, e := s.Appeal(ctx, hashes[0], c, attempt, appealCmd)
	if e != nil {
		t.Fatal(e)
	}
	retry, e := s.Appeal(ctx, hashes[0], c, attempt, appealCmd)
	if e != nil || retry.ID != appeal.ID {
		t.Fatal("appeal retry", e)
	}
	changed := appealCmd
	changed.Text = "متن متفاوت"
	if _, e = s.Appeal(ctx, hashes[0], c, attempt, changed); !errors.Is(e, Conflict) {
		t.Fatal("reused appeal request", e)
	}
	duplicate := appealCmd
	duplicate.RequestID = uid()
	if _, e = s.Appeal(ctx, hashes[0], c, attempt, duplicate); !errors.Is(e, Conflict) {
		t.Fatal("duplicate per version question", e)
	}
	archived := appealCmd
	archived.RequestID = uid()
	archived.Version = 1
	if _, e = s.Appeal(ctx, hashes[0], c, attempt, archived); !errors.Is(e, Conflict) {
		t.Fatal("appealing superseded version", e)
	}
	detail, e := s.AppealDetail(ctx, reviewers[0], c, appeal.ID)
	if e != nil || !detail.CanDecide || detail.Task == nil {
		t.Fatal(e)
	}
	if _, e = s.Publish(ctx, hashes[2], c, id, Publication{RequestID: uid(), ExpectedRevision: detail.SheetRevision, Reason: "انتشار"}); !errors.Is(e, Pending) {
		t.Fatal("open appeal publication", e)
	}
	decision := AppealDecision{RequestID: uid(), ExpectedRevision: detail.Appeal.Revision, ExpectedSheetRevision: detail.SheetRevision, Decision: "revise", Scores: map[string]int{"p": 70}, Feedback: "اصلاح معیار پس از اعتراض", Reply: "اعتراض بررسی شد؛ نمره پس از انتشار نسخهٔ تازه قابل مشاهده است.", Reason: "INTERNAL PRIVATE REASON"}
	if _, e = s.DecideAppeal(ctx, hashes[1], c, appeal.ID, decision); !errors.Is(e, access.Denied) {
		t.Fatal("grader adjudicated own appeal", e)
	}
	closed, e := s.DecideAppeal(ctx, reviewers[0], c, appeal.ID, decision)
	if e != nil || closed.Appeal.State != "closed" || *closed.Mark.Score100 != 70 {
		t.Fatal("appeal correction", e)
	}
	same, e := s.DecideAppeal(ctx, reviewers[0], c, appeal.ID, decision)
	if e != nil || same.SheetRevision != closed.SheetRevision {
		t.Fatal("appeal decision retry", e)
	}
	candidate, e := s.Candidate(ctx, hashes[0], c, attempt, 0)
	if e != nil || *candidate.Report.Score100 != *pub.Score100 || len(candidate.Appeals) != 1 || candidate.Appeals[0].Reply != decision.Reply {
		t.Fatal("candidate appeal result", candidate, e)
	}
	raw, _ := json.Marshal(candidate)
	if strings.Contains(string(raw), decision.Reason) || strings.Contains(string(raw), "reviewer_id") {
		t.Fatal("private appeal info leaked")
	}
	published, e := s.Publish(ctx, hashes[2], c, id, Publication{RequestID: uid(), ExpectedRevision: closed.SheetRevision, Reason: "انتشار اصلاح اعتراض"})
	if e != nil || *published.Score100 != *pub.Score100+30 {
		t.Fatal("appeal release", published, e)
	}
	objectiveAppeal, e := s.Appeal(ctx, hashes[0], c, attempt, AppealCommand{RequestID: uid(), Version: published.Version, QuestionID: objective, Text: "بررسی پاسخ عینی"})
	if e != nil {
		t.Fatal(e)
	}
	obj, e := s.AppealDetail(ctx, reviewers[2], c, objectiveAppeal.ID)
	if e != nil || obj.Task == nil || obj.Mark.Manual {
		t.Fatal("objective appeal", e)
	}
	keep := AppealDecision{RequestID: uid(), ExpectedRevision: obj.Appeal.Revision, ExpectedSheetRevision: obj.SheetRevision, Decision: "keep", Reply: "پاسخ مطابق نسخهٔ ثابت تصحیح شده است.", Reason: "بررسی پاسخ عینی"}
	if _, e = s.DecideAppeal(ctx, reviewers[2], c, objectiveAppeal.ID, keep); e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec("UPDATE marking_reviews SET primary_mark='{}' WHERE center=$1 AND id=$2", c, round.ID); e == nil {
		t.Fatal("review history mutation")
	}
	if _, e = db.Exec("UPDATE marking_appeals SET reply='changed' WHERE center=$1 AND id=$2", c, appeal.ID); e == nil {
		t.Fatal("closed appeal mutation")
	}
	queue, e := s.ReviewQueue(ctx, reviewers[0], c, 1)
	if e != nil || queue.Total < 4 {
		t.Fatal("review queue", queue, e)
	}
}
