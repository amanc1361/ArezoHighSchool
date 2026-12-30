package questionword

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"path"
	"strings"
)

const marker = "قالب بانک سؤال آرزو — نسخه ۱"

type field struct {
	Label, Value string
	Image        []byte
}
type node struct {
	Name     xml.Name
	Attrs    []xml.Attr
	Text     string
	Children []*node
}

func tree(data []byte) (*node, error) {
	d := xml.NewDecoder(bytes.NewReader(data))
	root := &node{}
	stack := []*node{root}
	tokens := 0
	for {
		t, e := d.Token()
		if e == io.EOF {
			break
		}
		if e != nil {
			return nil, Invalid
		}
		tokens++
		if tokens > 200000 {
			return nil, Invalid
		}
		switch v := t.(type) {
		case xml.StartElement:
			if len(stack) > 64 {
				return nil, Invalid
			}
			n := &node{Name: v.Name, Attrs: v.Attr}
			p := stack[len(stack)-1]
			p.Children = append(p.Children, n)
			stack = append(stack, n)
		case xml.EndElement:
			if len(stack) < 2 {
				return nil, Invalid
			}
			stack = stack[:len(stack)-1]
		case xml.CharData:
			stack[len(stack)-1].Text += string(v)
		case xml.Directive:
			return nil, Invalid
		}
	}
	if len(stack) != 1 {
		return nil, Invalid
	}
	return root, nil
}
func (n *node) find(name string) []*node {
	out := []*node{}
	if n.Name.Local == name {
		out = append(out, n)
	}
	for _, c := range n.Children {
		out = append(out, c.find(name)...)
	}
	return out
}
func (n *node) text() string {
	if n.Name.Local == "t" || n.Name.Local == "delText" {
		return n.Text
	}
	var b strings.Builder
	for _, c := range n.Children {
		b.WriteString(c.text())
		if c.Name.Local == "p" || c.Name.Local == "br" || c.Name.Local == "tab" {
			b.WriteString("\n")
		}
	}
	return b.String()
}
func (n *node) attr(name string) string {
	for _, a := range n.Attrs {
		if a.Name.Local == name {
			return a.Value
		}
	}
	return ""
}
func readParts(data []byte) (map[string][]byte, error) {
	if len(data) > 8<<20 {
		return nil, Invalid
	}
	z, e := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if e != nil || len(z.File) > 256 {
		return nil, Invalid
	}
	parts := map[string][]byte{}
	total := int64(0)
	for _, f := range z.File {
		if f.FileInfo().IsDir() {
			continue
		}
		name := f.Name
		if strings.Contains(name, "\\") || path.Clean(name) != name || strings.HasPrefix(name, "/") || strings.HasPrefix(name, "../") || parts[name] != nil || f.UncompressedSize64 > 64<<20 {
			return nil, Invalid
		}
		r, e := f.Open()
		if e != nil {
			return nil, Invalid
		}
		b, e := io.ReadAll(io.LimitReader(r, (64<<20)-total+1))
		r.Close()
		total += int64(len(b))
		if e != nil || total > 64<<20 {
			return nil, Invalid
		}
		parts[name] = b
	}
	if len(parts["word/document.xml"]) == 0 || len(parts["word/document.xml"]) > 4<<20 {
		return nil, Invalid
	}
	return parts, nil
}
func Parse(data []byte) (Payload, error) {
	out := Payload{Rows: []Row{}, Warnings: []Issue{}}
	parts, e := readParts(data)
	if e != nil {
		return out, e
	}
	doc, e := tree(parts["word/document.xml"])
	if e != nil {
		return out, e
	}
	rels := map[string]string{}
	if raw := parts["word/_rels/document.xml.rels"]; len(raw) > 0 {
		r, e := tree(raw)
		if e != nil {
			return out, e
		}
		for _, n := range r.find("Relationship") {
			if n.attr("TargetMode") == "External" {
				out.Warnings = append(out.Warnings, Issue{Message: "پیوند خارجی دریافت نمی‌شود؛ متن و تصویر را بازبینی کنید."})
				continue
			}
			target := path.Clean(path.Join("word", n.attr("Target")))
			if !strings.HasPrefix(target, "word/") {
				return out, Invalid
			}
			rels[n.attr("Id")] = target
		}
	}
	for name := range parts {
		lower := strings.ToLower(name)
		if strings.Contains(lower, "vbaproject") || strings.Contains(lower, "activex") {
			return out, Invalid
		}
		if strings.Contains(lower, "comments") || strings.Contains(lower, "footnotes") || strings.Contains(lower, "embeddings/") {
			out.Warnings = append(out.Warnings, Issue{Message: "یادداشت، پاورقی یا شیء پیوست وارد نمی‌شود؛ فایل اصلی را بازبینی کنید."})
		}
	}
	if len(doc.find("imagedata")) > 0 {
		out.Warnings = append(out.Warnings, Issue{Message: "تصویر قدیمی VML استخراج نشد؛ تصویر را در فایل به PNG یا JPEG تبدیل و دوباره بارگذاری کنید."})
	}
	if len(doc.find("oMath"))+len(doc.find("del"))+len(doc.find("ins")) > 0 {
		out.Warnings = append(out.Warnings, Issue{Message: "فرمول یا تغییرات رهگیری‌شده وجود دارد؛ متن استخراج‌شده را اصلاح و بازبینی کنید."})
	}
	// Template v2: plain-paragraph authoring format.
	{
		lines := []string{}
		for _, body := range doc.find("body") {
			for _, block := range body.Children {
				if block.Name.Local == "p" {
					lines = append(lines, strings.TrimSpace(block.text()))
				}
			}
		}
		if rows, ok := parseSimple(lines); ok {
			out.Rows = rows
			return out, nil
		}
	}
	for _, tbl := range doc.find("tbl") {
		fields := []field{}
		for _, tr := range tbl.Children {
			if tr.Name.Local != "tr" {
				continue
			}
			cells := []*node{}
			for _, c := range tr.Children {
				if c.Name.Local == "tc" {
					cells = append(cells, c)
				}
			}
			if len(cells) != 2 {
				continue
			}
			f := field{Label: strings.TrimSpace(cells[0].text()), Value: strings.TrimSpace(cells[1].text())}
			for _, b := range cells[1].find("blip") {
				target := rels[b.attr("embed")]
				img := parts[target]
				if len(img) == 0 {
					return out, Invalid
				}
				if f.Image != nil {
					return out, Invalid
				}
				if !validImage(img) {
					return out, Invalid
				}
				f.Image = img
			}
			fields = append(fields, f)
		}
		if len(fields) == 0 || fields[0].Label != "قالب" || fields[0].Value != marker {
			out.Warnings = append(out.Warnings, Issue{Message: "جدول بیرون از قالب تشخیص داده شد و به سؤال خودکار تبدیل نشد؛ بازبینی فایل لازم است."})
			continue
		}
		row := decodeFields(fields)
		row.Number = len(out.Rows) + 1
		out.Rows = append(out.Rows, row)
		if len(out.Rows) > 100 {
			return out, Invalid
		}
	}
	for _, body := range doc.find("body") {
		for _, block := range body.Children {
			if block.Name.Local == "p" {
				text := strings.TrimSpace(block.text())
				if text != "" && !strings.HasPrefix(text, "قالب تألیف بانک سؤال آرزو") && !strings.HasPrefix(text, "سؤال ") {
					out.Warnings = append(out.Warnings, Issue{Message: "متن بیرون از جدول قالب وارد نشد؛ فایل اصلی را بازبینی کنید: " + clipText(text, 200)})
				}
			}
		}
	}
	if len(out.Rows) == 0 {
		body := doc.find("body")
		if len(body) != 1 || strings.TrimSpace(body[0].text()) == "" {
			return out, Invalid
		}
		r := freeText(body[0].text())
		r.Number = 1
		out.Rows = append(out.Rows, r)
		out.Warnings = append(out.Warnings, Issue{Row: 1, Message: "فایل قالب آرزو نیست؛ متن آزاد استخراج شده و نوع، کلید و بارم باید دستی تکمیل شوند."})
	}
	return out, nil
}
func validImage(data []byte) bool {
	cfg, typ, e := image.DecodeConfig(bytes.NewReader(data))
	return e == nil && (typ == "png" || typ == "jpeg") && len(data) <= 3<<20 && cfg.Width > 0 && cfg.Height > 0 && cfg.Width <= 12000 && cfg.Height <= 12000 && cfg.Width*cfg.Height <= 36000000
}
func esc(s string) string { var b bytes.Buffer; _ = xml.EscapeText(&b, []byte(s)); return b.String() }
func paragraph(s string) string {
	var b strings.Builder
	b.WriteString(`<w:p><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr>`)
	for i, line := range strings.Split(s, "\n") {
		if i > 0 {
			b.WriteString(`<w:r><w:br/></w:r>`)
		}
		b.WriteString(`<w:r><w:rPr><w:rtl/><w:rFonts w:ascii="DejaVu Sans" w:hAnsi="DejaVu Sans" w:cs="DejaVu Sans"/></w:rPr><w:t xml:space="preserve">` + esc(line) + `</w:t></w:r>`)
	}
	b.WriteString(`</w:p>`)
	return b.String()
}
func imageXML(id string, index int, data []byte) string {
	cfg, _, _ := image.DecodeConfig(bytes.NewReader(data))
	w, h := int64(3800000), int64(3800000)
	if cfg.Width > 0 {
		h = w * int64(cfg.Height) / int64(cfg.Width)
		if h > 3800000 {
			h = 3800000
			w = h * int64(cfg.Width) / int64(cfg.Height)
		}
	}
	return fmt.Sprintf(`<w:p><w:r><w:drawing><wp:inline><wp:extent cx="%d" cy="%d"/><wp:docPr id="%d" name="تصویر"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="%d" name="تصویر"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="%s"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="%d" cy="%d"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`, w, h, index, index, id, w, h)
}
func Write(rows []Row, mode string) ([]byte, error) {
	if mode != "author" && mode != "candidate" && mode != "key" && mode != "guide" {
		return nil, Invalid
	}
	parts := map[string][]byte{}
	var doc, rels strings.Builder
	rels.WriteString(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`)
	doc.WriteString(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>`)
	doc.WriteString(paragraph(map[string]string{"author": "قالب تألیف بانک سؤال آرزو — نسخه ۱", "candidate": "دفترچهٔ سؤال داوطلب", "key": "کلید سؤال‌ها", "guide": "راهنمای تصحیح دبیر"}[mode]))
	imageCount := 0
	for i, r := range rows {
		doc.WriteString(paragraph(fmt.Sprintf("سؤال %d", i+1)))
		doc.WriteString(`<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="9500" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CCCCCC"/><w:left w:val="single" w:sz="4" w:color="CCCCCC"/><w:bottom w:val="single" w:sz="4" w:color="CCCCCC"/><w:right w:val="single" w:sz="4" w:color="CCCCCC"/><w:insideH w:val="single" w:sz="4" w:color="DDDDDD"/><w:insideV w:val="single" w:sz="4" w:color="DDDDDD"/></w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="2100"/><w:gridCol w:w="7400"/></w:tblGrid>`)
		for _, f := range encodeFields(r, mode) {
			doc.WriteString(`<w:tr><w:tc><w:tcPr><w:tcW w:w="2100" w:type="dxa"/><w:shd w:fill="F3F3F3"/></w:tcPr>` + paragraph(f.Label) + `</w:tc><w:tc><w:tcPr><w:tcW w:w="7400" w:type="dxa"/></w:tcPr>` + paragraph(f.Value))
			if len(f.Image) > 0 {
				if !validImage(f.Image) {
					return nil, Invalid
				}
				imageCount++
				id := fmt.Sprintf("img%d", imageCount)
				typ := "png"
				if f.Image[0] == 255 {
					typ = "jpeg"
				}
				name := fmt.Sprintf("media/%d.%s", imageCount, typ)
				parts["word/"+name] = f.Image
				rels.WriteString(`<Relationship Id="` + id + `" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="` + name + `"/>`)
				doc.WriteString(imageXML(id, imageCount, f.Image))
			}
			doc.WriteString(`</w:tc></w:tr>`)
		}
		doc.WriteString(`</w:tbl>` + paragraph(""))
	}
	doc.WriteString(`<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`)
	rels.WriteString(`</Relationships>`)
	parts["word/document.xml"] = []byte(doc.String())
	parts["word/_rels/document.xml.rels"] = []byte(rels.String())
	parts["_rels/.rels"] = []byte(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="document" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`)
	parts["[Content_Types].xml"] = []byte(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`)
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	for name, data := range parts {
		w, e := z.Create(name)
		if e != nil {
			return nil, e
		}
		if _, e = w.Write(data); e != nil {
			return nil, e
		}
	}
	if e := z.Close(); e != nil {
		return nil, e
	}
	return out.Bytes(), nil
}

func clipText(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

func styledParagraph(s string, size int, bold bool, color string) string {
	b := ""
	if bold {
		b = "<w:b/><w:bCs/>"
	}
	return fmt.Sprintf(`<w:p><w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:after="120"/></w:pPr><w:r><w:rPr><w:rtl/>%s<w:color w:val="%s"/><w:sz w:val="%d"/><w:szCs w:val="%d"/><w:rFonts w:ascii="DejaVu Sans" w:hAnsi="DejaVu Sans" w:cs="DejaVu Sans"/></w:rPr><w:t xml:space="preserve">%s</w:t></w:r></w:p>`, b, color, size, size, esc(s))
}

func writeSimpleDoc(blocks []string) ([]byte, error) {
	parts := map[string][]byte{}
	var doc strings.Builder
	doc.WriteString(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>`)
	for _, b := range blocks {
		doc.WriteString(b)
	}
	doc.WriteString(`<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`)
	parts["word/document.xml"] = []byte(doc.String())
	parts["_rels/.rels"] = []byte(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="document" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`)
	parts["[Content_Types].xml"] = []byte(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`)
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	for name, data := range parts {
		w, e := z.Create(name)
		if e != nil {
			return nil, e
		}
		if _, e = w.Write(data); e != nil {
			return nil, e
		}
	}
	if e := z.Close(); e != nil {
		return nil, e
	}
	return out.Bytes(), nil
}
