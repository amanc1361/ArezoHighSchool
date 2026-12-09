package questionword

import (
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
)

var labels = map[questiontype.Kind]string{questiontype.SingleChoice: "تک‌گزینه‌ای", questiontype.MultipleChoice: "چندپاسخی", questiontype.TrueFalse: "درست / نادرست", questiontype.TrueFalseSet: "درست / نادرست چندگزاره‌ای", questiontype.FillBlanks: "جای خالی چندقسمتی", questiontype.ShortAnswer: "پاسخ کوتاه", questiontype.Essay: "تشریحی متنی", questiontype.File: "پاسخ فایل‌دار", questiontype.Artwork: "اثر هنری", questiontype.Matching: "تطبیقی"}

func digits(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '۰' && r <= '۹' {
			return r - '۰' + '0'
		}
		if r >= '٠' && r <= '٩' {
			return r - '٠' + '0'
		}
		if r == '٫' {
			return '.'
		}
		return r
	}, s)
}
func points(v int) string               { return strconv.FormatFloat(float64(v)/100, 'f', -1, 64) }
func label(prefix string, i int) string { return fmt.Sprintf("%s %d", prefix, i+1) }
func encodeFields(r Row, mode string) []field {
	c := r.Command.Content
	kind := c.Kind
	if kind == "" {
		kind = questiontype.SingleChoice
	}
	out := []field{}
	put := func(k, v string) { out = append(out, field{Label: k, Value: v}) }
	if mode == "author" {
		put("قالب", marker)
	}
	put("نوع", labels[kind])
	put("متن", c.Prompt)
	put("بارم", points(c.Points100))
	if mode == "author" {
		put("مهارت", c.Skill)
		difficulty := map[string]string{"easy": "آسان", "medium": "متوسط", "hard": "دشوار"}[c.Difficulty]
		if difficulty == "" {
			difficulty = c.Difficulty
		}
		put("دشواری", difficulty)
		put("منبع", c.Source)
	}
	private := mode != "candidate"
	body := c.Body
	key := r.Command.StructuredKey
	if kind == questiontype.SingleChoice || kind == questiontype.MultipleChoice {
		var b questiontype.ChoiceBody
		var k questiontype.ChoiceKey
		_ = json.Unmarshal(body, &b)
		_ = json.Unmarshal(key, &k)
		if c.Kind == "" {
			for i, text := range c.Choices {
				b.Options = append(b.Options, questiontype.Option{ID: fmt.Sprintf("option-%d", i+1), Text: text})
			}
			b.FixedOrder = c.FixedOptions
			if r.Command.Key >= 0 && r.Command.Key < len(b.Options) {
				k.Correct = []string{b.Options[r.Command.Key].ID}
			}
		}
		indices := []string{}
		for i, o := range b.Options {
			if mode != "key" {
				put(label("گزینه", i), o.Text)
			}
			for _, correct := range k.Correct {
				if o.ID == correct {
					indices = append(indices, strconv.Itoa(i+1))
				}
			}
		}
		if mode == "author" {
			fixed := "خیر"
			if b.FixedOrder {
				fixed = "بله"
			}
			put("ترتیب ثابت", fixed)
		}
		if private {
			put("کلید", strings.Join(indices, ","))
		}
	} else if kind == questiontype.TrueFalse || kind == questiontype.TrueFalseSet {
		var b questiontype.TruthBody
		var k questiontype.TruthKey
		_ = json.Unmarshal(body, &b)
		_ = json.Unmarshal(key, &k)
		for i, p := range b.Parts {
			if mode != "key" {
				put(label("گزاره", i), p.Text)
				put(label("بارم جزء", i), points(p.Points100))
			}
			if private {
				v := ""
				if truth := k.Correct[p.ID]; truth != nil {
					if *truth {
						v = "درست"
					} else {
						v = "نادرست"
					}
				}
				put(label("کلید جزء", i), v)
			}
		}
	} else if kind == questiontype.FillBlanks || kind == questiontype.ShortAnswer {
		var b questiontype.TextBody
		var k questiontype.TextKey
		_ = json.Unmarshal(body, &b)
		_ = json.Unmarshal(key, &k)
		for i, p := range b.Parts {
			if mode != "key" {
				put(label("جزء", i), p.Label)
				put(label("بارم جزء", i), points(p.Points100))
			}
			if private {
				put(label("معادل جزء", i), strings.Join(k.Accepted[p.ID], "\n"))
			}
		}
	} else if kind == questiontype.Matching {
		var b questiontype.MatchBody
		var k questiontype.MatchKey
		_ = json.Unmarshal(body, &b)
		_ = json.Unmarshal(key, &k)
		for i, o := range b.Right {
			if mode != "key" {
				put(label("پاسخ تطبیق", i), o.Text)
			}
		}
		for i, p := range b.Left {
			if mode != "key" {
				put(label("عبارت", i), p.Text)
				put(label("بارم جزء", i), points(p.Points100))
			}
			if private {
				v := ""
				for j, o := range b.Right {
					if o.ID == k.Pairs[p.ID] {
						v = strconv.Itoa(j + 1)
					}
				}
				put(label("اتصال", i), v)
			}
		}
	} else {
		var b questiontype.WrittenBody
		var k questiontype.WrittenKey
		_ = json.Unmarshal(body, &b)
		_ = json.Unmarshal(key, &k)
		if mode != "key" {
			put("سقف نویسه", strconv.Itoa(b.MaxCharacters))
			put("سقف فایل", strconv.Itoa(b.MaxFiles))
		}
		if private {
			for i, p := range k.Criteria {
				put(label("معیار", i), p.Title)
				put(label("بارم معیار", i), points(p.Points100))
				if mode != "key" {
					put(label("راهنمای معیار", i), p.Guide)
				}
			}
			if mode != "key" {
				put("پاسخ نمونه", k.ModelResponse)
			}
		}
	}
	if mode != "key" {
		ref := r.Reference
		if c.Reference != nil {
			ref = &c.Reference.ReferenceData
		}
		if ref != nil {
			put("عنوان مرجع", ref.Title)
			put("متن مرجع", ref.Text)
			put("منبع مرجع", ref.Source)
			put("توضیح تصویر مرجع", ref.Alt)
			if len(r.ReferenceImage) > 0 {
				out = append(out, field{Label: "تصویر مرجع", Image: r.ReferenceImage})
			}
		}
		if len(r.Image) > 0 {
			out = append(out, field{Label: "تصویر", Image: r.Image})
			put("توضیح تصویر", c.Alt)
		}
	}
	return out
}
func decodeFields(fields []field) Row {
	r := Row{Issues: []string{}}
	m := map[string]field{}
	for _, f := range fields {
		key := digits(strings.TrimSpace(f.Label))
		if _, exists := m[key]; exists {
			r.Issues = append(r.Issues, "فیلد تکراری: "+key)
		}
		m[key] = f
	}
	get := func(k string) string { v := m[k].Value; delete(m, k); return strings.TrimSpace(v) }
	image := func(k string) []byte { v := m[k].Image; delete(m, k); return v }
	has := func(k string) bool { _, ok := m[k]; return ok }
	decimal := func(k string) int {
		v := digits(get(k))
		n, e := strconv.ParseFloat(v, 64)
		if e != nil || n <= 0 || n > 1000 || math.Abs(n*100-math.Round(n*100)) > 0.00001 {
			r.Issues = append(r.Issues, "بارم نامعتبر: "+k)
			return 0
		}
		return int(math.Round(n * 100))
	}
	integer := func(k string) int {
		v, e := strconv.Atoi(digits(get(k)))
		if e != nil {
			r.Issues = append(r.Issues, "عدد نامعتبر: "+k)
		}
		return v
	}
	get("قالب")
	name := get("نوع")
	kind := questiontype.Kind("")
	for k, l := range labels {
		if name == l || name == string(k) {
			kind = k
		}
	}
	if kind == "" {
		kind = questiontype.Essay
		r.Issues = append(r.Issues, "نوع سؤال ناشناخته است؛ در بازبینی نوع و کلید را تعیین کنید.")
	}
	c := questions.Content{Kind: kind, FormatVersion: 1, Prompt: get("متن"), Points100: decimal("بارم"), Skill: get("مهارت"), Difficulty: get("دشواری"), Source: get("منبع"), Choices: []string{}, Alt: get("توضیح تصویر")}
	if translated, ok := map[string]string{"آسان": "easy", "متوسط": "medium", "دشوار": "hard"}[c.Difficulty]; ok {
		c.Difficulty = translated
	}
	if c.Difficulty == "" {
		c.Difficulty = "medium"
	}
	if c.Skill == "" {
		c.Skill = "تحلیل"
	}
	r.Image = image("تصویر")
	var body, key any
	if kind == questiontype.SingleChoice || kind == questiontype.MultipleChoice {
		b := questiontype.ChoiceBody{}
		for i := 0; i < 8 && has(label("گزینه", i)); i++ {
			b.Options = append(b.Options, questiontype.Option{ID: label("option", i), Text: get(label("گزینه", i))})
		}
		if len(b.Options) == 0 {
			b.Options = []questiontype.Option{{ID: "option-1"}, {ID: "option-2"}}
		}
		for i := range b.Options {
			b.Options[i].ID = fmt.Sprintf("option-%d", i+1)
		}
		fixed := strings.TrimSpace(digits(get("ترتیب ثابت")))
		b.FixedOrder = fixed == "true" || fixed == "بله"
		if fixed != "" && fixed != "true" && fixed != "false" && fixed != "بله" && fixed != "خیر" {
			r.Issues = append(r.Issues, "ترتیب ثابت باید بله یا خیر باشد؛ مقدار استخراج‌شده بازبینی شود.")
		}
		k := questiontype.ChoiceKey{Correct: []string{}}
		for _, v := range strings.Split(strings.NewReplacer("،", ",", "؛", ",").Replace(digits(get("کلید"))), ",") {
			n, e := strconv.Atoi(strings.TrimSpace(v))
			if e == nil && n > 0 && n <= len(b.Options) {
				k.Correct = append(k.Correct, b.Options[n-1].ID)
			} else {
				r.Issues = append(r.Issues, "کلید گزینه را تعیین کنید.")
			}
		}
		body, key = b, k
	} else if kind == questiontype.TrueFalse || kind == questiontype.TrueFalseSet {
		b := questiontype.TruthBody{}
		k := questiontype.TruthKey{Correct: map[string]*bool{}}
		for i := 0; i < 30 && has(label("گزاره", i)); i++ {
			id := fmt.Sprintf("part-%d", i+1)
			b.Parts = append(b.Parts, questiontype.TruthPart{ID: id, Text: get(label("گزاره", i)), Points100: decimal(label("بارم جزء", i))})
			v := get(label("کلید جزء", i))
			if v == "درست" || v == "نادرست" {
				truth := v == "درست"
				k.Correct[id] = &truth
			}
		}
		if len(b.Parts) == 0 {
			b.Parts = []questiontype.TruthPart{{ID: "part-1", Points100: c.Points100}}
		}
		body, key = b, k
	} else if kind == questiontype.FillBlanks || kind == questiontype.ShortAnswer {
		b := questiontype.TextBody{}
		k := questiontype.TextKey{Accepted: map[string][]string{}}
		for i := 0; i < 30 && has(label("جزء", i)); i++ {
			id := fmt.Sprintf("part-%d", i+1)
			b.Parts = append(b.Parts, questiontype.TextPart{ID: id, Label: get(label("جزء", i)), Points100: decimal(label("بارم جزء", i))})
			k.Accepted[id] = strings.Split(get(label("معادل جزء", i)), "\n")
		}
		if len(b.Parts) == 0 {
			b.Parts = []questiontype.TextPart{{ID: "part-1", Points100: c.Points100}}
		}
		body, key = b, k
	} else if kind == questiontype.Matching {
		b := questiontype.MatchBody{}
		k := questiontype.MatchKey{Pairs: map[string]string{}}
		for i := 0; i < 30 && has(label("پاسخ تطبیق", i)); i++ {
			b.Right = append(b.Right, questiontype.Option{ID: fmt.Sprintf("option-%d", i+1), Text: get(label("پاسخ تطبیق", i))})
		}
		for i := 0; i < 30 && has(label("عبارت", i)); i++ {
			id := fmt.Sprintf("part-%d", i+1)
			b.Left = append(b.Left, questiontype.MatchItem{ID: id, Text: get(label("عبارت", i)), Points100: decimal(label("بارم جزء", i))})
			k.Pairs[id] = fmt.Sprintf("option-%d", integer(label("اتصال", i)))
		}
		if len(b.Left) == 0 {
			b.Left = []questiontype.MatchItem{{ID: "part-1"}, {ID: "part-2"}}
		}
		if len(b.Right) == 0 {
			b.Right = []questiontype.Option{{ID: "option-1"}, {ID: "option-2"}}
		}
		body, key = b, k
	} else {
		b := questiontype.WrittenBody{MaxCharacters: integer("سقف نویسه"), MaxFiles: integer("سقف فایل")}
		k := questiontype.WrittenKey{ModelResponse: get("پاسخ نمونه")}
		for i := 0; i < 30 && has(label("معیار", i)); i++ {
			k.Criteria = append(k.Criteria, questiontype.Criterion{ID: fmt.Sprintf("criterion-%d", i+1), Title: get(label("معیار", i)), Points100: decimal(label("بارم معیار", i)), Guide: get(label("راهنمای معیار", i))})
		}
		if len(k.Criteria) == 0 {
			k.Criteria = []questiontype.Criterion{{ID: "criterion-1", Points100: c.Points100}}
		}
		body, key = b, k
	}
	if has("عنوان مرجع") || has("متن مرجع") || has("تصویر مرجع") {
		r.Reference = &questions.ReferenceData{Title: get("عنوان مرجع"), Text: get("متن مرجع"), Source: get("منبع مرجع"), Alt: get("توضیح تصویر مرجع")}
		r.ReferenceImage = image("تصویر مرجع")
	}
	for name := range m {
		r.Issues = append(r.Issues, "فیلد پشتیبانی‌نشده: "+name)
	}
	c.Body = jsonBytes(body)
	r.Command = questions.Command{Content: c, StructuredKey: jsonBytes(key)}
	return r
}
func freeText(text string) Row {
	return Row{Command: questions.Command{Content: questions.Content{Kind: questiontype.Essay, FormatVersion: 1, Prompt: text, Points100: 100, Skill: "تحلیل", Difficulty: "medium", Choices: []string{}, Body: jsonBytes(questiontype.WrittenBody{MaxCharacters: 20000})}, StructuredKey: jsonBytes(questiontype.WrittenKey{Criteria: []questiontype.Criterion{{ID: "criterion-1", Points100: 100}}})}, Issues: []string{"نوع و روبریکِ متن آزاد را پیش از تأیید تکمیل کنید."}}
}

var _ = json.Valid
