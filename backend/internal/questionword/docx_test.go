package questionword

import (
	"archive/zip"
	"arezo/internal/questions/questiontype"
	"bytes"
	"context"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestTemplateRoundTrip(t *testing.T) {
	data, e := Template()
	if e != nil {
		t.Fatal(e)
	}
	p, e := Parse(data)
	if e != nil {
		t.Fatal(e)
	}
	if len(p.Rows) != 10 || len(p.Warnings) != 0 {
		t.Fatalf("rows %d warnings %v", len(p.Rows), p.Warnings)
	}
	for _, r := range p.Rows {
		c := r.Command.Content
		if len(r.Issues) > 0 {
			t.Errorf("%s: %v", c.Kind, r.Issues)
		}
		if _, e := questiontype.Parse(questiontype.Spec{Version: c.FormatVersion, Kind: c.Kind, Prompt: c.Prompt, Points100: c.Points100, Body: c.Body, Key: r.Command.StructuredKey}); e != nil {
			t.Errorf("%s: %v body=%s key=%s", c.Kind, e, c.Body, r.Command.StructuredKey)
		}
	}
	if p.Rows[0].Reference == nil || len(p.Rows[0].ReferenceImage) == 0 {
		t.Fatal("reference or image lost")
	}
	again, e := Write(p.Rows, "author")
	if e != nil {
		t.Fatal(e)
	}
	q, e := Parse(again)
	if e != nil || len(q.Rows) != 10 {
		t.Fatal(e, len(q.Rows))
	}
}
func TestCandidateHasNoPrivateAnswers(t *testing.T) {
	data, _ := Template()
	p, e := Parse(data)
	if e != nil {
		t.Fatal(e)
	}
	for i := range p.Rows {
		p.Rows[i].Command.StructuredKey = []byte(`{"sentinel":"PRIVATE_ANSWER_SENTINEL"}`)
	}
	data, e = Write(p.Rows, "candidate")
	if e != nil {
		t.Fatal(e)
	}
	z, e := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if e != nil {
		t.Fatal(e)
	}
	for _, f := range z.File {
		r, _ := f.Open()
		b, _ := io.ReadAll(r)
		r.Close()
		for _, s := range []string{"PRIVATE_ANSWER_SENTINEL", "کلید جزء", "پاسخ نمونه", "راهنمای معیار", "customXml", "comments.xml"} {
			if bytes.Contains(b, []byte(s)) {
				t.Fatalf("%s leaks %s", f.Name, s)
			}
		}
	}
}
func archive(t *testing.T, p map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for k, v := range p {
		f, e := w.Create(k)
		if e != nil {
			t.Fatal(e)
		}
		f.Write([]byte(v))
	}
	w.Close()
	return b.Bytes()
}
func TestUnsafeAndFreeText(t *testing.T) {
	doc := `<w:document xmlns:w="urn:w"><w:body><w:p><w:r><w:t>متن سؤال آزاد</w:t></w:r></w:p></w:body></w:document>`
	for _, p := range []map[string]string{{"../escape": "x", "word/document.xml": doc}, {"word/vbaProject.bin": "macro", "word/document.xml": doc}, {"word/document.xml": "<!DOCTYPE foo [<!ENTITY x 'bad'>]>" + doc}} {
		if _, e := Parse(archive(t, p)); e == nil {
			t.Fatal("unsafe accepted")
		}
	}
	p, e := Parse(archive(t, map[string]string{"word/document.xml": doc, "word/_rels/document.xml.rels": `<Relationships><Relationship Id="x" Target="https://example.invalid/secret" TargetMode="External"/></Relationships>`}))
	if e != nil || len(p.Rows) != 1 || len(p.Warnings) < 2 {
		t.Fatal(e, p)
	}
}

// Only our own template is passed to the host office process. Uploaded DOC files
// are converted by the separately sandboxed converter service.
func TestLegacyDocConverter(t *testing.T) {
	endpoint := os.Getenv("AREZO_TEST_WORD_CONVERTER_URL")
	if endpoint == "" {
		t.Skip("requires isolated converter")
	}
	dir := t.TempDir()
	data, e := Template()
	if e != nil {
		t.Fatal(e)
	}
	source := filepath.Join(dir, "template.docx")
	if e = os.WriteFile(source, data, 0600); e != nil {
		t.Fatal(e)
	}
	cmd := exec.Command("libreoffice", "-env:UserInstallation=file://"+filepath.Join(dir, "profile"), "--headless", "--convert-to", "doc:MS Word 97", "--outdir", dir, source)
	cmd.Env = append(os.Environ(), "HOME="+dir, "XDG_CACHE_HOME="+dir, "XDG_RUNTIME_DIR="+dir)
	if b, e := cmd.CombinedOutput(); e != nil {
		t.Fatalf("create trusted legacy fixture: %v %s", e, b)
	}
	legacy, e := os.ReadFile(filepath.Join(dir, "template.doc"))
	if e != nil {
		t.Fatal(e)
	}
	if out := os.Getenv("AREZO_TEST_WORD_ARTIFACT_DIR"); out != "" {
		os.MkdirAll(out, 0700)
		os.WriteFile(filepath.Join(out, "template.docx"), data, 0600)
		os.WriteFile(filepath.Join(out, "template.doc"), legacy, 0600)
	}
	converted, e := (HTTPConverter{URL: endpoint}).Convert(context.Background(), legacy)
	if e != nil {
		t.Fatal(e)
	}
	if out := os.Getenv("AREZO_TEST_WORD_ARTIFACT_DIR"); out != "" {
		os.WriteFile(filepath.Join(out, "converted.docx"), converted, 0600)
	}
	p, e := Parse(converted)
	if e != nil || len(p.Rows) != 10 {
		t.Fatalf("converted rows %d: %v", len(p.Rows), e)
	}
	for _, r := range p.Rows {
		c := r.Command.Content
		if _, e := questiontype.Parse(questiontype.Spec{Version: 1, Kind: c.Kind, Prompt: c.Prompt, Points100: c.Points100, Body: c.Body, Key: r.Command.StructuredKey}); e != nil {
			t.Fatalf("legacy %s %v", c.Kind, e)
		}
	}
	if len(p.Rows[0].ReferenceImage) == 0 {
		t.Fatal("legacy reference image lost")
	}
	if _, e = (HTTPConverter{URL: endpoint}).Convert(context.Background(), []byte("invalid doc")); e == nil {
		t.Fatal("invalid converted")
	}
	if out := os.Getenv("AREZO_TEST_WORD_ARTIFACT_DIR"); out != "" {
		os.MkdirAll(out, 0700)
		os.WriteFile(filepath.Join(out, "template.docx"), data, 0600)
		os.WriteFile(filepath.Join(out, "template.doc"), legacy, 0600)
		os.WriteFile(filepath.Join(out, "converted.docx"), converted, 0600)
	}
}

func TestOfficeSplitRunsPreserveSpaces(t *testing.T) {
	n, e := tree([]byte(`<w:p xmlns:w="urn:w"><w:r><w:t>بانک</w:t></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r><w:r><w:t>سؤال</w:t></w:r></w:p>`))
	if e != nil {
		t.Fatal(e)
	}
	if got := strings.TrimSpace(n.text()); got != "بانک سؤال" {
		t.Fatalf("split runs changed text: %q", got)
	}
}
