package questionword

import (
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	_ "github.com/lib/pq"
	"os"
	"strings"
	"testing"
)

func TestParseTextQuestionsAndTableKey(t *testing.T) {
	data := `۱. صورت سؤال اول؟
الف) گزینه یک
ب) گزینه دو
ج) گزینه سه
د) گزینه چهار

2. صورت سؤال دوم؟
الف) یک
ب)
18:39
باز ارسال از
ebrahim marufi
دو
ج) سه
د) چهار

پاسخنامه نمونه
سوال پاسخ سوال پاسخ
۱ ب ۲ د`
	p, err := ParseText([]byte(data))
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Rows) != 2 || len(p.Warnings) != 2 {
		t.Fatalf("rows=%d warnings=%v", len(p.Rows), p.Warnings)
	}
	var body questiontype.ChoiceBody
	var key questiontype.ChoiceKey
	if err := json.Unmarshal(p.Rows[1].Command.Content.Body, &body); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(p.Rows[1].Command.StructuredKey, &key); err != nil {
		t.Fatal(err)
	}
	if body.Options[1].Text != "دو" || len(key.Correct) != 1 || key.Correct[0] != "option-4" {
		t.Fatalf("body=%+v key=%+v", body, key)
	}
}

func TestParseTextMissingKeyAndImageWarning(t *testing.T) {
	p, err := ParseText([]byte("1. تصویر را ببینید؟\nالف) یک\nب) دو\nج) سه\nد) چهار"))
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Rows) != 1 || len(p.Rows[0].Issues) < 2 {
		t.Fatalf("%+v", p)
	}
	if _, err := ParseText([]byte(strings.Repeat("x", (2<<20)+1))); err == nil {
		t.Fatal("oversized text accepted")
	}
	if _, err := ParseText([]byte("۱. اول؟\nالف) یک\nب) دو\nج) سه\nد) چهار\n۱. دوم؟\nالف) یک\nب) دو\nج) سه\nد) چهار")); err == nil {
		t.Fatal("duplicate question number accepted")
	}
	if _, err := ParseText([]byte("۱. اول؟\nالف) یک\nب) دو\nج) سه\nد) چهار\nپاسخنامه\n۱ ب ۱ د")); err == nil {
		t.Fatal("duplicate answer key accepted")
	}
}

func TestParseProvidedTextSample(t *testing.T) {
	path := os.Getenv("AREZO_TEST_TEXT_SAMPLE")
	if path == "" {
		t.Skip("optional user-provided sample")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	p, err := ParseText(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Rows) != 100 {
		t.Fatalf("rows=%d", len(p.Rows))
	}
	if len(p.Warnings) != 2 || !strings.Contains(p.Warnings[0].Message, "8 قطعه") {
		t.Fatalf("warnings=%v", p.Warnings)
	}
	for i, row := range p.Rows {
		if row.Number != i+1 {
			t.Fatalf("row %d number %d", i, row.Number)
		}
		var body questiontype.ChoiceBody
		var key questiontype.ChoiceKey
		if json.Unmarshal(row.Command.Content.Body, &body) != nil || json.Unmarshal(row.Command.StructuredKey, &key) != nil || len(body.Options) != 4 || len(key.Correct) != 1 {
			t.Fatalf("row %d malformed", i+1)
		}
		for _, o := range body.Options {
			if strings.Contains(o.Text, "باز ارسال") || strings.Contains(o.Text, "ebrahim marufi") || strings.Contains(o.Text, "18:39") {
				t.Fatalf("row %d contains forwarding metadata", i+1)
			}
		}
		if i == 12 && !strings.Contains(body.Options[0].Text, "مذهبی و اجتماعی") {
			t.Fatal("question 13 option was cut")
		}
		if i == 37 && !strings.Contains(body.Options[1].Text, "استفاده از کاشی") {
			t.Fatal("question 38 option was cut")
		}
		if i == 94 && !strings.Contains(body.Options[3].Text, "فلزکاری") {
			t.Fatal("question 95 option was cut")
		}
		if expected, ok := map[int]string{25: "option-4", 50: "option-4", 75: "option-2", 100: "option-3"}[i+1]; ok && key.Correct[0] != expected {
			t.Fatalf("last answer-key row: question %d got %v", i+1, key.Correct)
		}
	}
}

func TestTextImportIsolated(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated database")
	}
	ctx := context.Background()
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = migrations.Apply(ctx, db, true); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, a ...any) {
		t.Helper()
		if _, e := db.Exec(q, a...); e != nil {
			t.Fatal(e)
		}
	}
	exec("INSERT INTO accounts(username,display_name,password_hash) VALUES('text-test-author','Text Test','unused') ON CONFLICT DO NOTHING")
	exec("INSERT INTO memberships(account_id,center,role,grants) SELECT id,'school','teacher',ARRAY['questions.design','questions.view'] FROM accounts WHERE username='text-test-author' ON CONFLICT(account_id,center) DO UPDATE SET grants=EXCLUDED.grants")
	h := sha256.Sum256([]byte("text-test-session"))
	exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,'school',now()+interval '1 hour' FROM accounts WHERE username='text-test-author' ON CONFLICT(token_hash) DO UPDATE SET expires_at=EXCLUDED.expires_at", h[:])
	var course string
	if err = db.QueryRow("INSERT INTO education_catalog(center,kind,code,title) VALUES('school','course',gen_random_uuid()::text,'درس آزمون متن') RETURNING id").Scan(&course); err != nil {
		t.Fatal(err)
	}
	text := "۱. پرسش اول؟\nالف) یک\nب) دو\nج) سه\nد) چهار\n۲. پرسش دوم؟\nالف) یک\nب) دو\nج) سه\nد) چهار\nپاسخنامه\n۱ ب ۲ د"
	s := Store{DB: db}
	b, err := s.StageText(ctx, h[:], "school", "sample.txt", []byte(text))
	if err != nil || len(b.Payload.Rows) != 2 {
		t.Fatalf("stage: %v %+v", err, b)
	}
	for i := range b.Payload.Rows {
		b.Payload.Rows[i].Command.Content.CourseID = course
	}
	commands := make([]questions.Command, 0, 2)
	for _, row := range b.Payload.Rows {
		commands = append(commands, row.Command)
	}
	b, err = s.Edit(ctx, h[:], "school", b.ID, Edit{ExpectedRevision: b.Revision, Rows: commands, Acknowledged: true})
	if err != nil {
		t.Fatal(err)
	}
	b, err = s.Confirm(ctx, h[:], "school", b.ID, b.Revision)
	if err != nil || len(b.QuestionIDs) != 2 {
		t.Fatalf("confirm: %v %+v", err, b)
	}
	var n int
	if err = db.QueryRow("SELECT count(*) FROM questions WHERE center='school' AND author_id=(SELECT id FROM accounts WHERE username='text-test-author')").Scan(&n); err != nil || n != 2 {
		t.Fatalf("count=%d error=%v", n, err)
	}
	if path := os.Getenv("AREZO_TEST_TEXT_SAMPLE"); path != "" {
		data, e := os.ReadFile(path)
		if e != nil {
			t.Fatal(e)
		}
		sample, e := s.StageText(ctx, h[:], "school", "sample-100.txt", data)
		if e != nil || len(sample.Payload.Rows) != 100 {
			t.Fatalf("sample stage: %v rows=%d", e, len(sample.Payload.Rows))
		}
		commands := make([]questions.Command, 0, 100)
		for _, row := range sample.Payload.Rows {
			c := row.Command
			c.Content.CourseID = course
			commands = append(commands, c)
		}
		sample, e = s.Edit(ctx, h[:], "school", sample.ID, Edit{ExpectedRevision: sample.Revision, Rows: commands, Acknowledged: true})
		if e != nil {
			t.Fatal(e)
		}
		sample, e = s.Confirm(ctx, h[:], "school", sample.ID, sample.Revision)
		if e != nil || len(sample.QuestionIDs) != 100 {
			t.Fatalf("sample confirm: %v ids=%d", e, len(sample.QuestionIDs))
		}
	}
}
