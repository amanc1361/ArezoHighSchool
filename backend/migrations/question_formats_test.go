package migrations

import (
	"database/sql"
	_ "github.com/lib/pq"
	"os"
	"testing"
)

func TestQuestionFormatsUpgrade(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated test database")
	}
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var suffix string
	if err = tx.QueryRow("SELECT replace(gen_random_uuid()::text,'-','')").Scan(&suffix); err != nil {
		t.Fatal(err)
	}
	// This schema and every row disappear on rollback; no shared fixture is altered.
	if _, err = tx.Exec("CREATE SCHEMA upgrade_" + suffix + "; SET LOCAL search_path TO upgrade_" + suffix); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(`CREATE TABLE question_versions(content jsonb NOT NULL,answer_key integer NOT NULL CHECK(answer_key BETWEEN 0 AND 7)); INSERT INTO question_versions VALUES('{"prompt":"نسخهٔ قدیمی","choices":["اول","دوم"]}',1)`); err != nil {
		t.Fatal(err)
	}
	var before string
	if err = tx.QueryRow("SELECT content::text FROM question_versions").Scan(&before); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(questionFormats); err != nil {
		t.Fatal(err)
	}
	var after string
	var key int
	var private []byte
	if err = tx.QueryRow("SELECT content::text,answer_key,structured_key FROM question_versions").Scan(&after, &key, &private); err != nil || before != after || key != 1 || private != nil {
		t.Fatal("legacy immutable version rewritten", before, after, key, err)
	}
	for _, content := range []string{`{"kind":"unknown","formatVersion":1,"body":{}}`, `{"kind":"multiple_choice","body":{}}`, `{"kind":"multiple_choice","formatVersion":1}`} {
		if _, err = tx.Exec("SAVEPOINT invalid_format"); err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec("INSERT INTO question_versions(content,answer_key,structured_key) VALUES($1,NULL,'{}')", content); err == nil {
			t.Fatal("invalid or incomplete format passed database check", content)
		}
		if _, err = tx.Exec("ROLLBACK TO SAVEPOINT invalid_format"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = tx.Exec(`INSERT INTO question_versions(content,answer_key,structured_key) VALUES('{"kind":"multiple_choice","formatVersion":1,"body":{}}',NULL,'{}')`); err != nil {
		t.Fatal("structured format not accepted", err)
	}
}
