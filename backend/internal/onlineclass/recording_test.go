package onlineclass

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEgressTokenHasRoomRecord(t *testing.T) {
	tok, err := egressToken("key", "secret", "room1")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := base64.RawURLEncoding.DecodeString(strings.Split(tok, ".")[1])
	if !strings.Contains(string(body), `"roomRecord":true`) {
		t.Fatalf("no roomRecord grant: %s", body)
	}
}

func TestEgressCallStartAndList(t *testing.T) {
	var methods []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		methods = append(methods, r.URL.Path)
		if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
			t.Error("missing bearer token")
		}
		var payload map[string]any
		_ = json.NewDecoder(r.Body).Decode(&payload)
		switch {
		case strings.HasSuffix(r.URL.Path, "StartRoomCompositeEgress"):
			if payload["room_name"] != "room1" {
				t.Errorf("room_name %v", payload["room_name"])
			}
			outs, _ := payload["file_outputs"].([]any)
			if len(outs) != 1 {
				t.Fatalf("file_outputs %v", payload["file_outputs"])
			}
			_, _ = w.Write([]byte(`{"egress_id":"EG_1","status":"EGRESS_STARTING"}`))
		case strings.HasSuffix(r.URL.Path, "ListEgress"):
			_, _ = w.Write([]byte(`{"items":[{"egress_id":"EG_1","status":"EGRESS_COMPLETE","file_results":[{"filename":"/recordings/x.mp4","duration":"60000000000","size":"12345"}]}]}`))
		default:
			t.Errorf("unexpected %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	t.Setenv("LIVEKIT_INTERNAL_URL", srv.URL)
	t.Setenv("LIVEKIT_URL", "wss://live.example.ir")
	st := rawSettings{secret: "secret"}
	st.URL = "wss://live.example.ir"
	st.APIKey = "key"
	var info egressInfo
	err := egressCall(context.Background(), st, "room1", "StartRoomCompositeEgress",
		map[string]any{"room_name": "room1", "file_outputs": []map[string]any{{"file_type": "MP4", "filepath": "/recordings/x.mp4"}}}, &info)
	if err != nil || info.EgressID != "EG_1" {
		t.Fatalf("%v %+v", err, info)
	}
	var list struct {
		Items []egressInfo `json:"items"`
	}
	if err := egressCall(context.Background(), st, "room1", "ListEgress", map[string]any{"room_name": "room1"}, &list); err != nil {
		t.Fatal(err)
	}
	size, dur := list.Items[0].sizeDuration()
	if size != 12345 || dur != 60 {
		t.Fatalf("size %d dur %d", size, dur)
	}
	if len(methods) != 2 {
		t.Fatalf("methods %v", methods)
	}
}

func TestEgressBaseURLExternal(t *testing.T) {
	t.Setenv("LIVEKIT_INTERNAL_URL", "http://livekit:7880")
	t.Setenv("LIVEKIT_URL", "wss://live.example.ir")
	st := rawSettings{}
	st.URL = "wss://live.example.ir"
	if got := egressBaseURL(st); got != "http://livekit:7880" {
		t.Fatalf("bundled: %s", got)
	}
	st.URL = "wss://other.example.com"
	if got := egressBaseURL(st); got != "https://other.example.com" {
		t.Fatalf("external: %s", got)
	}
}

func TestRecordingsDirEnv(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("RECORDINGS_DIR", dir)
	if recordingsDir() != dir {
		t.Fatal(recordingsDir())
	}
	if _, err := os.Stat(filepath.Join(dir, "x.mp4")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}
