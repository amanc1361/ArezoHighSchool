package questions

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"sync"
	"testing"
)

func testSharedReferences(t *testing.T, db *sql.DB, s Service, author, viewer, foreign []byte, course, image string) {
	t.Helper()
	ctx := context.Background()
	uid := func() string {
		t.Helper()
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, e := db.Exec(query, args...); e != nil {
			t.Fatal(e)
		}
	}
	cmd := ReferenceCommand{RequestID: uid(), Value: ReferenceData{Title: "مرجع " + uid(), Text: "متن مشترک نسخه اول", ImageID: image, Alt: "تصویر مرجع", Source: "منبع اولیه"}}
	refs := make([]ReferenceRecord, 2)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range refs {
		wg.Add(1)
		go func(i int) { defer wg.Done(); refs[i], errs[i] = s.SaveReference(ctx, author, "school", "", cmd) }(i)
	}
	wg.Wait()
	for _, e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	r := refs[0]
	if r.ID != refs[1].ID || r.Version != 1 {
		t.Fatal("duplicate reference", refs)
	}
	if _, e := s.SaveReference(ctx, viewer, "school", "", cmd); !errors.Is(e, access.Denied) {
		t.Fatal("viewer authored reference", e)
	}
	if _, e := s.ReadReference(ctx, foreign, "school", r.ID, 1); !errors.Is(e, access.Denied) {
		t.Fatal("cross-center reference", e)
	}
	listed, e := s.ListReferences(ctx, viewer, "school", cmd.Value.Title, 1)
	if e != nil || listed.Total != 1 || listed.Items[0].CanEdit {
		t.Fatal("reference picker", listed, e)
	}
	name := "ref-author-" + uid()
	exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'مؤلف دوم','unused')", name)
	exec("INSERT INTO memberships(account_id,center,role,grants) SELECT id,'school','teacher',ARRAY['questions.design','questions.view'] FROM accounts WHERE username=$1", name)
	hash := sha256.Sum256([]byte(name))
	second := hash[:]
	exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,'school',now()+interval '1 hour' FROM accounts WHERE username=$2", second, name)
	foreignEdit := cmd
	foreignEdit.RequestID = uid()
	foreignEdit.ExpectedVersion = 1
	if _, e := s.SaveReference(ctx, second, "school", r.ID, foreignEdit); !errors.Is(e, access.Denied) {
		t.Fatal("different author changed shared reference", e)
	}
	// A second author may reuse the image via the shared reference, never by guessing an image ID.
	question := Command{RequestID: uid(), Content: Content{CourseID: course, Prompt: "سؤال اول", Choices: []string{"الف", "ب"}, Skill: "تحلیل", Difficulty: "medium", Points100: 100, Reference: &SharedReference{ID: r.ID, Version: 1, ReferenceData: ReferenceData{Title: "FORGED", Text: "FORGED", ImageID: uid()}}}, Key: 0}
	q1, e := s.Save(ctx, author, "school", "", question)
	if e != nil || q1.Content.Reference.Title != cmd.Value.Title || q1.Content.Reference.ImageID != image {
		t.Fatal("snapshot not resolved by server", q1, e)
	}
	question.RequestID = uid()
	question.Content.Prompt = "سؤال دوم"
	q2, e := s.Save(ctx, second, "school", "", question)
	if e != nil {
		t.Fatal(e)
	}
	cmd.RequestID = uid()
	cmd.ExpectedVersion = 1
	cmd.Value.Title += " اصلاح"
	cmd.Value.Text = "متن مشترک نسخه دوم"
	updated, e := s.SaveReference(ctx, author, "school", r.ID, cmd)
	if e != nil || updated.Version != 2 {
		t.Fatal(updated, e)
	}
	cmd.RequestID = uid()
	if _, e = s.SaveReference(ctx, author, "school", r.ID, cmd); !errors.Is(e, Conflict) {
		t.Fatal("stale reference edit", e)
	}
	for _, q := range []Version{q1, q2} {
		saved, e := s.Read(ctx, viewer, "school", q.ID, 1)
		if e != nil || saved.Content.Reference.Version != 1 || saved.Content.Reference.Text != "متن مشترک نسخه اول" {
			t.Fatal("reference edit changed historical question", saved, e)
		}
	}
	question.ExpectedVersion = 1
	question.RequestID = uid()
	question.Content.Reference = &updated.SharedReference
	newer, e := s.Save(ctx, author, "school", q1.ID, question)
	if e != nil || newer.Version != 2 || newer.Content.Reference.Version != 2 {
		t.Fatal("explicit reference upgrade", newer, e)
	}
	if _, _, e = (Postgres{DB: db}).LoadReference(ctx, "school", image, q2.ID, 1); e != nil {
		t.Fatal("version-bound shared image", e)
	}
	if _, _, e = (Postgres{DB: db}).LoadReference(ctx, "academy", image, q2.ID, 1); !errors.Is(e, Missing) {
		t.Fatal("version image crossed center", e)
	}
	exec("UPDATE memberships SET grants=grants||ARRAY['questions.delete'] WHERE center='school' AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$1)", author)
	d := deletion.Service{DB: db}
	img, e := d.Preview(ctx, author, "school", "question-images", image, "delete")
	if e != nil || len(img.Blockers) == 0 {
		t.Fatal("historical reference image deletable", img, e)
	}
	preview, e := d.Preview(ctx, author, "school", "question-references", r.ID, "delete")
	if e != nil || len(preview.Blockers) != 0 {
		t.Fatal("soft delete preview", preview, e)
	}
	if e = d.Apply(ctx, author, "school", "question-references", r.ID, "delete", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	if _, e = s.ReadReference(ctx, viewer, "school", r.ID, 1); !errors.Is(e, Missing) {
		t.Fatal("deleted reference selectable", e)
	}
	old, e := s.Read(ctx, viewer, "school", q2.ID, 1)
	if e != nil || old.Content.Reference.Text != "متن مشترک نسخه اول" {
		t.Fatal("deleted reference erased snapshot", old, e)
	}
	if _, _, e = (Postgres{DB: db}).Load(ctx, viewer, "school", image); e != nil {
		t.Fatal("deleted reference erased historical image", e)
	}
	question.RequestID = uid()
	question.ExpectedVersion = 0
	if _, e = s.Save(ctx, author, "school", "", question); !errors.Is(e, Invalid) {
		t.Fatal("new question linked deleted reference", e)
	}
	preview, e = d.Preview(ctx, author, "school", "question-references", r.ID, "restore")
	if e != nil {
		t.Fatal(e)
	}
	if e = d.Apply(ctx, author, "school", "question-references", r.ID, "restore", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	if _, e = s.ReadReference(ctx, viewer, "school", r.ID, 1); e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec("UPDATE question_reference_versions SET title='بازنویسی' WHERE center='school' AND reference_id=$1", r.ID); e == nil {
		t.Fatal("reference version was mutable")
	}
}
