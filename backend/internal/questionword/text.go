package questionword

import (
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

var textQuestion = regexp.MustCompile(`^([0-9۰-۹٠-٩]{1,3})[.)．:-]\s*(.*)$`)
var textOption = regexp.MustCompile(`^(الف|ب|ج|د)[).．:-]\s*(.*)$`)
var textAnswer = regexp.MustCompile(`([0-9۰-۹٠-٩]{1,3})\s*[:.)-]?\s*(الف|ب|ج|د)(?:\s|$)`)
var forwardedTime = regexp.MustCompile(`^[0-9۰-۹٠-٩]{1,2}:[0-9۰-۹٠-٩]{2}$`)

func textNumber(s string) (int, error) { return strconv.Atoi(digits(s)) }

// ParseText stages numbered, four-option Persian questions and a separate answer
// key. It never guesses an answer or drops an unrecognized content line silently.
func ParseText(data []byte) (Payload, error) {
	out := Payload{Rows: []Row{}, Warnings: []Issue{}}
	if len(data) == 0 || len(data) > 2<<20 || !utf8.Valid(data) {
		return out, fmt.Errorf("%w: متن باید UTF-8 و حداکثر ۲ مگابایت باشد", Invalid)
	}
	if rows, ok := parseSimple(strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")); ok {
		out.Rows = rows
		return out, nil
	}
	lines := strings.Split(strings.ReplaceAll(strings.TrimPrefix(string(data), "\ufeff"), "\r\n", "\n"), "\n")
	type draft struct {
		number  int
		line    int
		prompt  []string
		options map[string][]string
		last    string
		issues  []string
	}
	var drafts []*draft
	var current *draft
	answers := map[int]string{}
	inKey := false
	forwarded := 0
	for i := 0; i < len(lines); i++ {
		line := i + 1
		s := strings.TrimSpace(lines[i])
		if s == "" {
			continue
		}
		if forwardedTime.MatchString(s) && i+2 < len(lines) && strings.TrimSpace(lines[i+1]) == "باز ارسال از" && strings.TrimSpace(lines[i+2]) != "" {
			i += 2
			forwarded++
			continue
		}
		if strings.HasPrefix(s, "پاسخنامه") || strings.HasPrefix(s, "پاسخ نامه") || strings.HasPrefix(s, "پاسخ‌نامه") || strings.HasPrefix(s, "کلید پاسخ") || strings.HasPrefix(s, "کلید سؤال") || strings.HasPrefix(s, "کلید سوال") {
			inKey = true
			current = nil
			continue
		}
		if inKey {
			if strings.Contains(s, "سوال پاسخ") || strings.Contains(s, "سؤال پاسخ") {
				continue
			}
			matches := textAnswer.FindAllStringSubmatch(s, -1)
			if len(matches) == 0 {
				out.Warnings = append(out.Warnings, Issue{Message: fmt.Sprintf("خط %d پاسخنامه خوانده نشد: %s", line, clipText(s, 100))})
				continue
			}
			if strings.TrimSpace(textAnswer.ReplaceAllString(s, "")) != "" {
				out.Warnings = append(out.Warnings, Issue{Message: fmt.Sprintf("خط %d پاسخنامه دارای متن خوانده‌نشده است: %s", line, clipText(s, 100))})
			}
			for _, m := range matches {
				n, _ := textNumber(m[1])
				if n < 1 || n > 100 {
					out.Warnings = append(out.Warnings, Issue{Message: fmt.Sprintf("خط %d: شمارهٔ کلید خارج از محدوده است", line)})
					continue
				}
				if _, ok := answers[n]; ok {
					return out, fmt.Errorf("%w: کلید سؤال %d در پاسخنامه تکراری است", Invalid, n)
				}
				answers[n] = m[2]
			}
			continue
		}
		if m := textQuestion.FindStringSubmatch(s); m != nil {
			n, _ := textNumber(m[1])
			if n < 1 || n > 100 || len(drafts) >= 100 {
				return out, fmt.Errorf("%w: شماره یا تعداد سؤال‌ها باید بین ۱ تا ۱۰۰ باشد", Invalid)
			}
			current = &draft{number: n, line: line, prompt: []string{m[2]}, options: map[string][]string{}}
			drafts = append(drafts, current)
			continue
		}
		if s == "---" || strings.HasPrefix(s, "## ") {
			continue
		}
		if current == nil {
			out.Warnings = append(out.Warnings, Issue{Message: fmt.Sprintf("خط %d بیرون از سؤال خوانده نشد: %s", line, clipText(s, 100))})
			continue
		}
		if m := textOption.FindStringSubmatch(s); m != nil {
			if _, exists := current.options[m[1]]; exists {
				current.issues = append(current.issues, "گزینهٔ "+m[1]+" تکراری است.")
			}
			current.options[m[1]] = append(current.options[m[1]], m[2])
			current.last = m[1]
			continue
		}
		if current.last == "" {
			current.prompt = append(current.prompt, s)
		} else {
			current.options[current.last] = append(current.options[current.last], s)
		}
	}
	if len(drafts) == 0 {
		return out, fmt.Errorf("%w: هیچ سؤال شماره‌داری پیدا نشد", Invalid)
	}
	seen := map[int]bool{}
	for _, d := range drafts {
		issues := append([]string{}, d.issues...)
		if seen[d.number] {
			return out, fmt.Errorf("%w: شمارهٔ سؤال %d در خط %d تکراری است", Invalid, d.number, d.line)
		}
		seen[d.number] = true
		prompt := strings.TrimSpace(strings.Join(d.prompt, " "))
		if prompt == "" {
			issues = append(issues, "صورت سؤال خالی است.")
		}
		if strings.Contains(prompt, "تصویر") {
			issues = append(issues, "در صورت سؤال به تصویر اشاره شده، اما فایل متنی تصویر ندارد؛ نیاز تصویر را بررسی کنید.")
		}
		options := make([]questiontype.Option, 0, 4)
		for i, label := range []string{"الف", "ب", "ج", "د"} {
			value := strings.TrimSpace(strings.Join(d.options[label], " "))
			if value == "" {
				issues = append(issues, "گزینهٔ "+label+" خالی یا ناموجود است.")
			}
			options = append(options, questiontype.Option{ID: fmt.Sprintf("option-%d", i+1), Text: value})
		}
		key := questiontype.ChoiceKey{Correct: []string{}}
		if label, ok := answers[d.number]; ok {
			for i, candidate := range []string{"الف", "ب", "ج", "د"} {
				if label == candidate {
					key.Correct = []string{fmt.Sprintf("option-%d", i+1)}
				}
			}
		} else {
			issues = append(issues, "کلید پاسخ این سؤال در پاسخنامه پیدا نشد.")
		}
		out.Rows = append(out.Rows, Row{Number: d.number, Command: questions.Command{Content: questions.Content{Kind: questiontype.SingleChoice, FormatVersion: 1, Prompt: prompt, Points100: 100, Skill: "دانش و فهم", Difficulty: "medium", Choices: []string{}, Body: jsonBytes(questiontype.ChoiceBody{Options: options, FixedOrder: true})}, StructuredKey: jsonBytes(key)}, Issues: issues})
	}
	for n := range answers {
		if !seen[n] {
			out.Warnings = append(out.Warnings, Issue{Row: n, Message: "کلید پاسخ بدون سؤال متناظر پیدا شد."})
		}
	}
	if len(answers) == 0 {
		out.Warnings = append(out.Warnings, Issue{Message: "پاسخنامه پیدا نشد؛ کلید همهٔ سؤال‌ها را دستی تعیین کنید."})
	}
	if forwarded > 0 {
		out.Warnings = append(out.Warnings, Issue{Message: fmt.Sprintf("%d قطعهٔ مشخصات بازفرست پیام از متن حذف شد؛ اتصال جمله‌های اطراف آن را بازبینی کنید.", forwarded)})
	}
	out.Warnings = append(out.Warnings, Issue{Message: "بارم پیش‌فرض هر سؤال ۱ و مهارت پیش‌فرض «دانش و فهم» است؛ پیش از ثبت نهایی آن‌ها را برای درس خود بررسی کنید."})
	return out, nil
}
