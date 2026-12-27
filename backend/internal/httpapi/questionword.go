package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/questions"
	"arezo/internal/questionword"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
)

func WordRoutes(base http.Handler, s questionword.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	root := "/api/centers/{center}/question-word"
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			h := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, h[:])
			switch {
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار این عملیات Word را ندارید.")
			case errors.Is(e, questionword.Missing), errors.Is(e, questions.Missing):
				problem(w, 404, "دسته پیدا نشد یا مهلت بازبینی تمام شده است.")
			case errors.Is(e, questionword.Conflict), errors.Is(e, questions.Conflict):
				problem(w, 409, "نسخهٔ دسته تغییر کرده است؛ بازخوانی کنید.")
			case errors.Is(e, questionword.Invalid), errors.Is(e, questions.Invalid):
				detail := strings.TrimPrefix(e.Error(), questionword.Invalid.Error()+": ")
				if detail == questionword.Invalid.Error() {
					detail = ""
				}
				detail = strings.ReplaceAll(detail, questions.Invalid.Error(), "ساختار یا مشخصات معتبر نیست")
				if detail != "" {
					detail = " " + detail
				}
				problem(w, 422, "فایل، متن یا سؤال معتبر نیست."+detail)
			default:
				internal(w, e)
			}
		})
	}
	download := func(w http.ResponseWriter, data []byte, name string) {
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
		w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
		w.Write(data)
	}
	handle("GET "+root+"/template", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		if e := s.Allow(r.Context(), h, r.PathValue("center"), "questions.design"); e != nil {
			return e
		}
		data, e := questionword.Template()
		if e == nil {
			download(w, data, "arezo-questions-v1.docx")
		}
		return e
	})
	handle("POST "+root+"/batches", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		if e := s.Allow(r.Context(), h, r.PathValue("center"), "questions.design"); e != nil {
			return e
		}
		r.Body = http.MaxBytesReader(w, r.Body, 9<<20)
		if e := r.ParseMultipartForm(9 << 20); e != nil {
			return questionword.Invalid
		}
		defer r.MultipartForm.RemoveAll()
		file, header, e := r.FormFile("file")
		if e != nil {
			return questionword.Invalid
		}
		defer file.Close()
		data, e := io.ReadAll(io.LimitReader(file, (8<<20)+1))
		if e != nil {
			return e
		}
		out, e := s.Stage(r.Context(), h, r.PathValue("center"), header.Filename, data)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("POST "+root+"/text-batches", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in struct {
			Text   string `json:"text"`
			Source string `json:"source"`
		}
		if !wordJSON(w, r, &in) {
			return questionword.Invalid
		}
		out, e := s.StageText(r.Context(), h, r.PathValue("center"), in.Source, []byte(in.Text))
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("GET "+root+"/batches/{batch}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		out, e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("batch"))
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("PUT "+root+"/batches/{batch}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in questionword.Edit
		if !wordJSON(w, r, &in) {
			return questionword.Invalid
		}
		out, e := s.Edit(r.Context(), h, r.PathValue("center"), r.PathValue("batch"), in)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("POST "+root+"/batches/{batch}/confirm", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in struct {
			ExpectedRevision int `json:"expectedRevision"`
		}
		if !wordJSON(w, r, &in) {
			return questionword.Invalid
		}
		out, e := s.Confirm(r.Context(), h, r.PathValue("center"), r.PathValue("batch"), in.ExpectedRevision)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("DELETE "+root+"/batches/{batch}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in struct {
			ExpectedRevision int `json:"expectedRevision"`
		}
		if !wordJSON(w, r, &in) {
			return questionword.Invalid
		}
		e := s.Cancel(r.Context(), h, r.PathValue("center"), r.PathValue("batch"), in.ExpectedRevision)
		if e == nil {
			output(w, 200, map[string]bool{"ok": true})
		}
		return e
	})
	handle("POST "+root+"/export", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in questionword.ExportRequest
		if !wordJSON(w, r, &in) {
			return questionword.Invalid
		}
		data, e := s.Export(r.Context(), h, r.PathValue("center"), in)
		if e == nil {
			download(w, data, "arezo-"+in.Mode+".docx")
		}
		return e
	})
	return mux
}
func wordJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if !strings.EqualFold(typ, "application/json") {
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<20))
	d.DisallowUnknownFields()
	return d.Decode(v) == nil && d.Decode(new(any)) == io.EOF
}
