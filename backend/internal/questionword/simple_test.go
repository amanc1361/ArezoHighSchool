package questionword

import (
	"strings"
	"testing"
)

// The untouched template (examples + blank blocks) must import nothing.
func TestTemplateItselfImportsNothing(t *testing.T) {
	data, err := Template()
	if err != nil {
		t.Fatal(err)
	}
	out, err := Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Rows) != 0 {
		t.Fatalf("template rows=%d, want 0", len(out.Rows))
	}
}

func TestSimpleFilledParse(t *testing.T) {
	text := strings.Join([]string{
		"سؤال ۱ | تستی",
		"بارم: ۱ | سطح: متوسط | درس: ریاضی | مبحث: معادلهٔ درجهٔ یک | منبع: کتاب درسی صفحهٔ ۴۲",
		"جواب معادلهٔ ۲x + ۶ = ۱۴ کدام است؟",
		"الف) ۲", "ب) ۴", "ج) ۶", "د) ۸",
		"پاسخ: ب",
		"توضیح پاسخ: از دو طرف ۶ کم می‌شود؛ ۲x = ۸ و x = ۴.",
		"سؤال ۲ | تشریحی",
		"بارم: ۲ | سطح: دشوار | درس: ادبیات | مبحث: آرایه‌های ادبی | منبع: امتحان نهایی ۱۴۰۳",
		"در بیت «چو ایران نباشد تن من مباد» دو آرایهٔ ادبی را با توضیح بنویسید.",
		"پاسخ نمونه: «ایران» و «تن» تناسب دارند.",
		"معیارها: تشخیص آرایه‌ها=۱؛ توضیح درست=۱",
	}, "\n")
	out, err := ParseText([]byte(text))
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Rows) != 2 {
		t.Fatalf("rows=%d", len(out.Rows))
	}
	first := out.Rows[0]
	if first.Command.Content.Subject != "ریاضی" || first.Command.Content.Difficulty != "medium" || first.Command.Content.Source == "" || first.Command.Content.Topic == "" {
		t.Fatalf("meta not detected: %+v", first.Command.Content)
	}
	if !strings.Contains(string(first.Command.StructuredKey), "option-2") || !strings.Contains(string(first.Command.StructuredKey), "x = ۴") {
		t.Fatalf("answer/explanation not detected: %s", first.Command.StructuredKey)
	}
	if len(first.Issues) != 0 {
		t.Fatalf("unexpected issues: %v", first.Issues)
	}
	second := out.Rows[1]
	if second.Command.Content.Difficulty != "hard" || second.Command.Content.Points100 != 200 {
		t.Fatalf("descriptive meta: %+v", second.Command.Content)
	}
	if !strings.Contains(string(second.Command.StructuredKey), "تشخیص آرایه‌ها") {
		t.Fatalf("criteria: %s", second.Command.StructuredKey)
	}
}

func TestSimpleMissingAnswerIssue(t *testing.T) {
	out, err := ParseText([]byte("سؤال ۱ | تستی\nبارم: ۱ | سطح: آسان\nصورت؟\nالف) یک\nب) دو\n"))
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Rows) != 1 || len(out.Rows[0].Issues) == 0 {
		t.Fatalf("expected issue: %+v", out.Rows)
	}
}
