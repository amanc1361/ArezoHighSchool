package httpapi

import (
	"encoding/json"
	"io"
	"mime"
	"net/http"
)

func decodeRecord(w http.ResponseWriter, r *http.Request, out any) bool {
	return decodeRecordLimit(w, r, out, 65536)
}

func decodeRecordLimit(w http.ResponseWriter, r *http.Request, out any, limit int64) bool {
	typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if typ != "application/json" {
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	d.DisallowUnknownFields()
	return d.Decode(out) == nil && d.Decode(&struct{}{}) == io.EOF
}
