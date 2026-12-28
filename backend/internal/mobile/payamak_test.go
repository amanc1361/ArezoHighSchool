package mobile

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPayamakTemplateSend(t *testing.T) {
	var gotPath string
	var got map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"Value":"1234567890123456","RetStatus":1,"StrRetStatus":"Ok"}`))
	}))
	defer server.Close()
	original := payamakBaseURL
	payamakBaseURL = server.URL
	defer func() { payamakBaseURL = original }()

	state, id, detail := payamakTemplate(context.Background(), "user", "pass", "09120000000", 4242, []string{"123456", "هنرستان آرزو"})
	if state != "accepted" || id != "1234567890123456" || !strings.Contains(detail, "RetStatus=1") {
		t.Fatal(state, id, detail)
	}
	if gotPath != "/api/SendSMS/BaseServiceNumber" || got["username"] != "user" || got["password"] != "pass" ||
		got["to"] != "09120000000" || got["bodyId"] != float64(4242) || got["text"] != "123456;هنرستان آرزو" {
		t.Fatal(gotPath, got)
	}
}

func TestPayamakRejectedAndFreeText(t *testing.T) {
	var got map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&got)
		_, _ = w.Write([]byte(`{"Value":"-1","RetStatus":35,"StrRetStatus":"InvalidData"}`))
	}))
	defer server.Close()
	original := payamakBaseURL
	payamakBaseURL = server.URL
	defer func() { payamakBaseURL = original }()

	state, _, detail := payamakFreeText(context.Background(), "user", "pass", "1000", "09120000000", "سلام")
	if state != "failed" || !strings.Contains(detail, "InvalidData") {
		t.Fatal(state, detail)
	}
	if got["from"] != "1000" || got["text"] != "سلام" || got["isflash"] != false {
		t.Fatal(got)
	}
}

func TestTemplateVariablesOrder(t *testing.T) {
	got := TemplateVariables("کد ورود {0} برای {نام} در {center}؛ تکرار {0}")
	want := []string{"0", "نام", "center"}
	if len(got) != len(want) {
		t.Fatal(got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatal(got)
		}
	}
}
