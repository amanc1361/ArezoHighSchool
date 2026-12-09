package questionword

import (
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"bytes"
	_ "embed"
	"encoding/json"
	"image"
	"image/color"
	"image/draw"
	"image/png"
)

//go:embed samples.json
var samples []byte

func Template() ([]byte, error) {
	var fixtures []struct {
		Kind questiontype.Kind `json:"kind"`
		Body json.RawMessage   `json:"body"`
		Key  json.RawMessage   `json:"key"`
	}
	if e := json.Unmarshal(samples, &fixtures); e != nil {
		return nil, e
	}
	rows := []Row{}
	illustration := image.NewRGBA(image.Rect(0, 0, 240, 120))
	draw.Draw(illustration, illustration.Bounds(), &image.Uniform{color.White}, image.Point{}, draw.Src)
	draw.Draw(illustration, image.Rect(20, 20, 130, 100), &image.Uniform{color.RGBA{30, 100, 190, 255}}, image.Point{}, draw.Src)
	draw.Draw(illustration, image.Rect(160, 35, 210, 85), &image.Uniform{color.RGBA{240, 205, 30, 255}}, image.Point{}, draw.Src)
	var encoded bytes.Buffer
	_ = png.Encode(&encoded, illustration)
	imageData := encoded.Bytes()
	for i, f := range fixtures {
		r := Row{Command: questions.Command{Content: questions.Content{Kind: f.Kind, FormatVersion: 1, Body: f.Body, Prompt: "نمونهٔ " + labels[f.Kind] + "؛ صورت سؤال را در این خانه بنویسید.", Points100: 100, Skill: "تحلیل", Difficulty: "medium", Choices: []string{}}, StructuredKey: f.Key}}
		if i < 2 {
			r.Reference = &questions.ReferenceData{Title: "مرجع مشترک نمونه", Text: "این متن مرجع دو سؤال نخست است.", Alt: "مستطیل آبی و مربع زرد", Source: "قالب آموزشی آرزو"}
			r.ReferenceImage = imageData
		}
		rows = append(rows, r)
	}
	return Write(rows, "author")
}
