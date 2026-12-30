package questionword

import (
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"regexp"
	"strconv"
	"strings"
)

// Simple, human authoring format (template v2). One question per block:
//
//	سؤال ۱ | تستی
//	بارم: ۱ | سطح: متوسط | درس: ریاضی | مبحث: معادله | منبع: کتاب درسی ص ۴۲
//	صورت سؤال…؟
//	الف) …  ب) …  ج) …  د) …
//	پاسخ: ب
//	توضیح پاسخ: …
//
//	سؤال ۲ | تشریحی
//	بارم: ۲ | سطح: دشوار | منبع: امتحان نهایی ۱۴۰۳
//	صورت سؤال…
//	پاسخ نمونه: …
//	معیارها: درستی محتوا=۱؛ استدلال=۱
var (
	simpleHead   = regexp.MustCompile(`^س[ؤو]ال\s*([0-9۰-۹٠-٩]+)?\s*(?:[|｜\-–—:：]\s*(.*))?$`)
	simpleOption = regexp.MustCompile(`^(الف|ب|ج|د|ه|و)[).．:：\-]\s*(.*)$`)
	simpleMeta   = regexp.MustCompile(`^(بارم|سطح|دشواری|درس|مبحث|منبع|مهارت|نوع)\s*[:：]\s*(.*)$`)
)

type simpleQ struct {
	kind, prompt, answer, explanation, model, criteria string
	options                                            []string
	points                                             float64
	level, subject, topic, source, skill               string
	issues                                             []string
	section                                            string // "", "model", "explanation"
}

func parseSimple(lines []string) ([]Row, bool) {
	var qs []*simpleQ
	var cur *simpleQ
	seen := false
	ignore := false // inside the worked-example section of the template
	flushMeta := func(s string) {
		for _, part := range strings.FieldsFunc(s, func(r rune) bool { return r == '|' || r == '｜' }) {
			part = strings.TrimSpace(part)
			if m := simpleMeta.FindStringSubmatch(part); m != nil {
				v := strings.TrimSpace(m[2])
				switch m[1] {
				case "بارم":
					if f := strings.Fields(v); len(f) > 0 {
						cur.points, _ = strconv.ParseFloat(digits(f[0]), 64)
					}
				case "سطح", "دشواری":
					cur.level = v
				case "درس":
					cur.subject = v
				case "مبحث":
					cur.topic = v
				case "منبع":
					cur.source = v
				case "مهارت":
					cur.skill = v
				case "نوع":
					cur.kind = v
				}
			} else if part != "" && cur.kind == "" {
				cur.kind = part
			}
		}
	}
	for _, raw := range lines {
		s := strings.TrimSpace(strings.Trim(raw, "‌ "))
		if s == "" || s == "---" || strings.HasPrefix(s, "راهنما") && cur == nil {
			continue
		}
		if m := simpleHead.FindStringSubmatch(s); m != nil && (m[1] != "" || m[2] != "") {
			seen = true
			cur = &simpleQ{points: 1, level: "متوسط"}
			if !ignore {
				qs = append(qs, cur)
			}
			if m[2] != "" {
				flushMeta(m[2])
			}
			continue
		}
		if strings.HasPrefix(s, "مثال سؤال") {
			ignore = true
			cur = nil
			continue
		}
		if strings.HasPrefix(s, "بلوک‌های خالی") {
			ignore = false
			cur = nil
			continue
		}
		if strings.HasPrefix(s, "بلوک ") || strings.HasPrefix(s, "قانون‌های") || strings.HasPrefix(s, "قالب سؤال") || strings.HasPrefix(s, "نکته:") {
			if cur != nil {
				cur.section = ""
			}
			continue
		}
		if cur == nil {
			continue
		}
		// meta line (may contain several | separated fields)
		if strings.Contains(s, ":") || strings.Contains(s, "：") {
			parts := strings.FieldsFunc(s, func(r rune) bool { return r == '|' || r == '｜' })
			allMeta := len(parts) > 0
			for _, p := range parts {
				if !simpleMeta.MatchString(strings.TrimSpace(p)) {
					allMeta = false
				}
			}
			if allMeta {
				flushMeta(s)
				cur.section = ""
				continue
			}
		}
		switch {
		case strings.HasPrefix(s, "پاسخ نمونه:") || strings.HasPrefix(s, "پاسخ نمونه："):
			cur.section = "model"
			cur.model = strings.TrimSpace(s[strings.IndexAny(s, ":：")+len(":"):])
		case strings.HasPrefix(s, "توضیح پاسخ:") || strings.HasPrefix(s, "توضیح:"):
			cur.section = "explanation"
			cur.explanation = strings.TrimSpace(s[strings.IndexAny(s, ":：")+1:])
		case strings.HasPrefix(s, "معیارها:") || strings.HasPrefix(s, "معیار:"):
			cur.section = ""
			cur.criteria = strings.TrimSpace(s[strings.IndexAny(s, ":：")+1:])
		case strings.HasPrefix(s, "پاسخ:") || strings.HasPrefix(s, "پاسخ صحیح:") || strings.HasPrefix(s, "کلید:"):
			cur.section = ""
			cur.answer = strings.TrimSpace(s[strings.IndexAny(s, ":：")+1:])
		default:
			if m := simpleOption.FindStringSubmatch(s); m != nil {
				cur.options = append(cur.options, strings.TrimSpace(m[2]))
				cur.section = ""
			} else if cur.section == "model" {
				cur.model += "\n" + s
			} else if cur.section == "explanation" {
				cur.explanation += "\n" + s
			} else if len(cur.options) > 0 {
				cur.options[len(cur.options)-1] += " " + s
			} else {
				if cur.prompt != "" {
					cur.prompt += "\n"
				}
				cur.prompt += s
			}
		}
	}
	if !seen || len(qs) == 0 {
		return nil, false
	}
	rows := []Row{}
	for _, q := range qs {
		if strings.HasPrefix(strings.TrimSpace(q.prompt), "صورت سؤال را اینجا بنویسید") {
			continue // untouched blank block from the template
		}
		rows = append(rows, q.row(len(rows)+1))
	}
	return rows, true
}

func (q *simpleQ) row(n int) Row {
	level := map[string]string{"آسان": "easy", "متوسط": "medium", "دشوار": "hard", "سخت": "hard", "easy": "easy", "medium": "medium", "hard": "hard"}[strings.TrimSpace(q.level)]
	if level == "" {
		level = "medium"
		q.issues = append(q.issues, "سطح سؤال شناخته نشد؛ «آسان»، «متوسط» یا «دشوار» بنویسید.")
	}
	points100 := int(q.points*100 + 0.5)
	if points100 <= 0 {
		points100 = 100
		q.issues = append(q.issues, "بارم نامعتبر است؛ پیش‌فرض ۱ در نظر گرفته شد.")
	}
	skill := q.skill
	if skill == "" {
		skill = "تحلیل"
	}
	c := questions.Content{FormatVersion: 1, Prompt: strings.TrimSpace(q.prompt), Points100: points100, Skill: skill, Difficulty: level, Source: q.source, Subject: q.subject, Topic: q.topic, Choices: []string{}}
	if c.Prompt == "" {
		q.issues = append(q.issues, "صورت سؤال خالی است.")
	}
	kindText := q.kind
	isChoice := len(q.options) > 0 || strings.Contains(kindText, "تستی") || strings.Contains(kindText, "چندگزینه") || strings.Contains(kindText, "گزینه")
	var body, key any
	if isChoice {
		c.Kind = questiontype.SingleChoice
		if strings.Contains(kindText, "چندپاسخی") {
			c.Kind = questiontype.MultipleChoice
		}
		b := questiontype.ChoiceBody{}
		for i, o := range q.options {
			b.Options = append(b.Options, questiontype.Option{ID: "option-" + strconv.Itoa(i+1), Text: o})
		}
		if len(b.Options) < 2 {
			q.issues = append(q.issues, "سؤال تستی دست‌کم دو گزینه می‌خواهد؛ گزینه‌ها را با «الف)»، «ب)»… بنویسید.")
			for len(b.Options) < 2 {
				b.Options = append(b.Options, questiontype.Option{ID: "option-" + strconv.Itoa(len(b.Options)+1)})
			}
		}
		k := questiontype.ChoiceKey{Correct: []string{}, Explanation: strings.TrimSpace(q.explanation)}
		letters := map[string]int{"الف": 0, "ب": 1, "ج": 2, "د": 3, "ه": 4, "و": 5}
		ans := strings.TrimSpace(strings.TrimPrefix(q.answer, "گزینهٔ"))
		ans = strings.TrimSpace(strings.TrimPrefix(ans, "گزینه"))
		if ans == "" {
			q.issues = append(q.issues, "پاسخ سؤال مشخص نیست؛ خط «پاسخ: ب» را اضافه کنید.")
		} else {
			for _, tok := range strings.FieldsFunc(ans, func(r rune) bool { return r == '،' || r == ',' || r == 'و' || r == ' ' }) {
				tok = strings.Trim(tok, ")‌")
				if idx, ok := letters[tok]; ok && idx < len(b.Options) {
					k.Correct = append(k.Correct, b.Options[idx].ID)
				} else if num, e := strconv.Atoi(digits(tok)); e == nil && num >= 1 && num <= len(b.Options) {
					k.Correct = append(k.Correct, b.Options[num-1].ID)
				} else {
					// answer given as full option text
					found := false
					for _, o := range b.Options {
						if strings.TrimSpace(o.Text) == tok {
							k.Correct = append(k.Correct, o.ID)
							found = true
						}
					}
					if !found {
						q.issues = append(q.issues, "پاسخ «"+tok+"» با هیچ گزینه‌ای جور نیست.")
					}
				}
			}
		}
		body, key = b, k
	} else {
		c.Kind = questiontype.Essay
		model := strings.TrimSpace(q.model)
		if model == "" {
			model = strings.TrimSpace(q.explanation)
		}
		if q.answer != "" && model == "" {
			model = q.answer
		}
		if model == "" {
			q.issues = append(q.issues, "پاسخ نمونهٔ سؤال تشریحی نوشته نشده است؛ خط «پاسخ نمونه: …» را اضافه کنید.")
		}
		k := questiontype.WrittenKey{ModelResponse: model}
		for _, part := range strings.FieldsFunc(q.criteria, func(r rune) bool { return r == '؛' || r == ';' }) {
			kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
			if len(kv) == 2 {
				p, _ := strconv.ParseFloat(digits(strings.TrimSpace(kv[1])), 64)
				k.Criteria = append(k.Criteria, questiontype.Criterion{ID: "criterion-" + strconv.Itoa(len(k.Criteria)+1), Title: strings.TrimSpace(kv[0]), Points100: int(p*100 + 0.5)})
			}
		}
		if len(k.Criteria) == 0 {
			k.Criteria = []questiontype.Criterion{{ID: "criterion-1", Title: "پاسخ کامل", Points100: points100}}
		}
		body, key = questiontype.WrittenBody{MaxCharacters: 20000}, k
	}
	c.Body = jsonBytes(body)
	return Row{Number: n, Command: questions.Command{Content: c, StructuredKey: jsonBytes(key)}, Issues: q.issues}
}
