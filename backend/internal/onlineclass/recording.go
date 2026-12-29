package onlineclass

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"arezo/internal/access"
)

// RecordingFailed is returned when the LiveKit Egress service cannot be
// reached or rejects the request (e.g. egress container not running).
var RecordingFailed = errors.New("recording failed")

type Recording struct {
	ID              string     `json:"id"`
	SessionID       string     `json:"sessionId,omitempty"`
	Title           string     `json:"title"`
	ClassTitle      string     `json:"classTitle"`
	Status          string     `json:"status"` // starting|recording|stopping|ready|failed
	Size            int64      `json:"size"`
	DurationSeconds int64      `json:"durationSeconds"`
	Error           string     `json:"error,omitempty"`
	StartedAt       time.Time  `json:"startedAt"`
	EndedAt         *time.Time `json:"endedAt,omitempty"`
	CanDelete       bool       `json:"canDelete"`
	fileName        string
	egressID        string
	room            string
	startedBy       int64
}

func recordingsDir() string {
	if d := os.Getenv("RECORDINGS_DIR"); d != "" {
		return d
	}
	return "/recordings"
}

func newUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// egressBaseURL is where the API reaches the LiveKit server HTTP API.
// Inside Docker that is http://livekit:7880; for an external LiveKit set by
// the admin it is derived from the wss:// URL.
func egressBaseURL(st rawSettings) string {
	if internal := os.Getenv("LIVEKIT_INTERNAL_URL"); internal != "" {
		// If the admin pointed the panel at a different LiveKit host than the
		// bundled one, recordings must go to that host instead. A localhost
		// LIVEKIT_URL is only the manual-compose placeholder for the bundled
		// server (public address lives in the panel), not an external host;
		// likewise a different resolved API key means external.
		envURL := os.Getenv("LIVEKIT_URL")
		envKey := os.Getenv("LIVEKIT_API_KEY")
		externalKey := envKey != "" && st.APIKey != "" && st.APIKey != envKey
		if !externalKey && (envURL == "" || sameHost(st.URL, envURL) ||
			isLocalHost(hostOf(envURL)) || isLocalHost(hostOf(st.URL))) {
			return strings.TrimRight(internal, "/")
		}
	}
	u, err := url.Parse(st.URL)
	if err != nil || u.Host == "" {
		return ""
	}
	scheme := "https"
	if u.Scheme == "ws" {
		scheme = "http"
	}
	return scheme + "://" + u.Host
}

func sameHost(a, b string) bool {
	ua, err1 := url.Parse(a)
	ub, err2 := url.Parse(b)
	return err1 == nil && err2 == nil && ua.Host == ub.Host
}

func egressToken(apiKey, secret, room string) (string, error) {
	now := time.Now()
	claims := map[string]any{
		"iss": apiKey, "sub": "arezo-recorder",
		"iat": now.Unix(), "nbf": now.Unix(), "exp": now.Add(10 * time.Minute).Unix(),
		"video": map[string]any{"room": room, "roomRecord": true, "roomAdmin": true, "roomList": true},
	}
	header, _ := json.Marshal(map[string]string{"alg": "HS256", "typ": "JWT"})
	body, _ := json.Marshal(claims)
	enc := base64.RawURLEncoding.EncodeToString
	unsigned := enc(header) + "." + enc(body)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(unsigned))
	return unsigned + "." + enc(mac.Sum(nil)), nil
}

var egressHTTP = &http.Client{Timeout: 10 * time.Second}

// egressCall posts a Twirp JSON request to the LiveKit Egress API.
func egressCall(ctx context.Context, st rawSettings, room, method string, payload any, out any) error {
	base := egressBaseURL(st)
	if base == "" {
		return RecordingFailed
	}
	tok, err := egressToken(st.APIKey, st.secret, room)
	if err != nil {
		return err
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		base+"/twirp/livekit.Egress/"+method, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := egressHTTP.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", RecordingFailed, err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("%w: egress %s: %s", RecordingFailed, resp.Status, strings.TrimSpace(string(data)))
	}
	if out != nil {
		if err := json.Unmarshal(data, out); err != nil {
			return fmt.Errorf("%w: %v", RecordingFailed, err)
		}
	}
	return nil
}

type egressInfo struct {
	EgressID string `json:"egress_id"`
	Status   string `json:"status"`
	Error    string `json:"error"`
	Started  string `json:"started_at"`
	Ended    string `json:"ended_at"`
	Files    []struct {
		Filename string `json:"filename"`
		Duration string `json:"duration"`
		Size     string `json:"size"`
	} `json:"file_results"`
	File *struct {
		Filename string `json:"filename"`
		Duration string `json:"duration"`
		Size     string `json:"size"`
	} `json:"file"`
}

func (e egressInfo) sizeDuration() (int64, int64) {
	var size, dur int64
	files := e.Files
	if e.File != nil {
		files = append(files, *e.File)
	}
	for _, f := range files {
		if v, err := strconv.ParseInt(f.Size, 10, 64); err == nil && v > size {
			size = v
		}
		if v, err := strconv.ParseInt(f.Duration, 10, 64); err == nil {
			// LiveKit reports duration in nanoseconds.
			if sec := v / int64(time.Second); sec > dur {
				dur = sec
			}
		}
	}
	return size, dur
}

// sessionAccess resolves a session for recording, mirroring Join's rules.
func (s Store) sessionAccess(ctx context.Context, u User, center, sessionID string) (room, title, classTitle string, teacher bool, sessID any, err error) {
	if sessionID == "test" {
		if u.Role != "admin" || !u.CanManage {
			return "", "", "", false, nil, access.Denied
		}
		return "arezo-" + center + "-test", "کلاس آزمایشی", "", true, nil, nil
	}
	var starts, ends time.Time
	var isTeacher, isStudent bool
	err = s.DB.QueryRowContext(ctx, `SELECT COALESCE(ps.snapshot->>'offeringTitle','کلاس'),COALESCE(ps.snapshot->>'classTitle',''),ps.starts_at,ps.ends_at,
	 EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=ps.center AND i.session_id=ps.id AND i.account_id=$3),
	 EXISTS(SELECT FROM calendar_published_students st WHERE st.center=ps.center AND st.session_id=ps.id AND st.account_id=$3)
	 FROM calendar_published_sessions ps WHERE ps.center=$1 AND ps.id::text=$2 AND ps.state='scheduled'`,
		center, sessionID, u.AccountID).Scan(&title, &classTitle, &starts, &ends, &isTeacher, &isStudent)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", "", false, nil, NotFound
	}
	if err != nil {
		return "", "", "", false, nil, err
	}
	if u.Role != "admin" && !isTeacher && !isStudent {
		return "", "", "", false, nil, access.Denied
	}
	now := time.Now()
	if now.Before(starts.Add(-15*time.Minute)) || now.After(ends.Add(30*time.Minute)) {
		return "", "", "", false, nil, Invalid
	}
	return "arezo-" + center + "-" + sessionID, title, classTitle, isTeacher || u.Role == "admin", sessionID, nil
}

func (s Store) gate(ctx context.Context, hash []byte, center string) (User, rawSettings, error) {
	u, err := s.user(ctx, hash, center)
	if err != nil {
		return u, rawSettings{}, err
	}
	st, err := s.settings(ctx, center)
	if err != nil {
		return u, st, err
	}
	isAdmin := u.Role == "admin" && u.CanManage
	if !st.Enabled && !isAdmin {
		return u, st, Disabled
	}
	return u, st, nil
}

const recordingCols = `id::text,COALESCE(session_id::text,''),title,class_title,status,size,duration_seconds,error,started_at,ended_at,file_name,egress_id,room,started_by`

func scanRecording(rows interface{ Scan(...any) error }, r *Recording) error {
	var ended sql.NullTime
	err := rows.Scan(&r.ID, &r.SessionID, &r.Title, &r.ClassTitle, &r.Status, &r.Size,
		&r.DurationSeconds, &r.Error, &r.StartedAt, &ended, &r.fileName, &r.egressID, &r.room, &r.startedBy)
	if err == nil && ended.Valid {
		r.EndedAt = &ended.Time
	}
	return err
}

func (s Store) activeRecording(ctx context.Context, center, room string) (*Recording, error) {
	var r Recording
	err := scanRecording(s.DB.QueryRowContext(ctx,
		`SELECT `+recordingCols+` FROM online_class_recordings
		 WHERE center=$1 AND room=$2 AND status IN ('starting','recording','stopping')
		 ORDER BY started_at DESC LIMIT 1`, center, room), &r)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// StartRecording starts a low-resource room-composite MP4 recording
// (480p/15fps) through LiveKit Egress. Teacher of the session or admin only.
func (s Store) StartRecording(ctx context.Context, hash []byte, center, sessionID string) (Recording, error) {
	u, st, err := s.gate(ctx, hash, center)
	if err != nil {
		return Recording{}, err
	}
	if !st.Enabled || !st.RecordingEnabled || !st.Ready {
		return Recording{}, Invalid
	}
	room, title, classTitle, teacher, sessID, err := s.sessionAccess(ctx, u, center, sessionID)
	if err != nil {
		return Recording{}, err
	}
	if !teacher || (!u.CanRecord && u.Role != "admin") {
		return Recording{}, access.Denied
	}
	if active, err := s.activeRecording(ctx, center, room); err != nil {
		return Recording{}, err
	} else if active != nil {
		return *active, nil // idempotent: already recording
	}
	id := newUUID()
	fileName := id + ".mp4"
	var r Recording
	err = scanRecording(s.DB.QueryRowContext(ctx,
		`INSERT INTO online_class_recordings(id,center,session_id,room,title,class_title,file_name,started_by)
		 VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING `+recordingCols,
		id, center, sessID, room, title, classTitle, fileName, u.AccountID), &r)
	if err != nil {
		return Recording{}, err
	}
	var info egressInfo
	payload := map[string]any{
		"room_name": room,
		"layout":    "speaker",
		"encoding_options": map[string]any{
			"width": 854, "height": 480, "framerate": 15,
			"video_bitrate": 800, "audio_bitrate": 64, "key_frame_interval": 4,
		},
		"file_outputs": []map[string]any{{
			"file_type": "MP4",
			"filepath":  filepath.Join(recordingsDir(), fileName),
		}},
	}
	if err := egressCall(ctx, st, room, "StartRoomCompositeEgress", payload, &info); err != nil {
		_, _ = s.DB.ExecContext(ctx, `UPDATE online_class_recordings SET status='failed',error=$2,ended_at=now() WHERE id=$1`,
			id, "سرویس ضبط در دسترس نیست")
		return Recording{}, err
	}
	r.egressID = info.EgressID
	r.Status = "recording"
	_, _ = s.DB.ExecContext(ctx, `UPDATE online_class_recordings SET status='recording',egress_id=$2 WHERE id=$1`, id, info.EgressID)
	return r, nil
}

// StopRecording stops the active recording of a session (teacher/admin).
func (s Store) StopRecording(ctx context.Context, hash []byte, center, sessionID string) (Recording, error) {
	u, st, err := s.gate(ctx, hash, center)
	if err != nil {
		return Recording{}, err
	}
	room, _, _, teacher, _, err := s.sessionAccess(ctx, u, center, sessionID)
	if err != nil {
		return Recording{}, err
	}
	if !teacher || (!u.CanRecord && u.Role != "admin") {
		return Recording{}, access.Denied
	}
	active, err := s.activeRecording(ctx, center, room)
	if err != nil {
		return Recording{}, err
	}
	if active == nil {
		return Recording{}, NotFound
	}
	if active.egressID != "" {
		var info egressInfo
		if err := egressCall(ctx, st, room, "StopEgress",
			map[string]any{"egress_id": active.egressID}, &info); err != nil {
			return Recording{}, err
		}
	}
	active.Status = "stopping"
	_, _ = s.DB.ExecContext(ctx, `UPDATE online_class_recordings SET status='stopping' WHERE id=$1`, active.ID)
	// Give egress a moment, then sync so short recordings finish right away.
	s.syncRecordings(ctx, st, center, room)
	if updated, err := s.recordingByID(ctx, center, active.ID); err == nil {
		return updated, nil
	}
	return *active, nil
}

func (s Store) recordingByID(ctx context.Context, center, id string) (Recording, error) {
	var r Recording
	err := scanRecording(s.DB.QueryRowContext(ctx,
		`SELECT `+recordingCols+` FROM online_class_recordings WHERE center=$1 AND id::text=$2`, center, id), &r)
	if errors.Is(err, sql.ErrNoRows) {
		return r, NotFound
	}
	return r, err
}

// syncRecordings polls Egress for unfinished recordings (one room, or all
// rooms of the center when room is empty) and finalizes finished files.
func (s Store) syncRecordings(ctx context.Context, st rawSettings, center, room string) {
	if !st.Ready {
		return
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT DISTINCT room FROM online_class_recordings
		WHERE center=$1 AND status IN ('starting','recording','stopping') AND ($2='' OR room=$2)`, center, room)
	if err != nil {
		return
	}
	var rooms []string
	for rows.Next() {
		var rm string
		if rows.Scan(&rm) == nil {
			rooms = append(rooms, rm)
		}
	}
	rows.Close()
	for _, rm := range rooms {
		var list struct {
			Items []egressInfo `json:"items"`
		}
		if err := egressCall(ctx, st, rm, "ListEgress", map[string]any{"room_name": rm}, &list); err != nil {
			continue
		}
		for _, info := range list.Items {
			s.applyEgressInfo(ctx, center, info)
		}
	}
}

func (s Store) applyEgressInfo(ctx context.Context, center string, info egressInfo) {
	if info.EgressID == "" {
		return
	}
	size, dur := info.sizeDuration()
	switch info.Status {
	case "EGRESS_COMPLETE", "EGRESS_LIMIT_REACHED":
		// Fall back to the file on the shared volume for size.
		var fileName string
		_ = s.DB.QueryRowContext(ctx, `SELECT file_name FROM online_class_recordings WHERE center=$1 AND egress_id=$2`,
			center, info.EgressID).Scan(&fileName)
		if size == 0 && fileName != "" {
			if fi, err := os.Stat(filepath.Join(recordingsDir(), filepath.Base(fileName))); err == nil {
				size = fi.Size()
			}
		}
		_, _ = s.DB.ExecContext(ctx, `UPDATE online_class_recordings
			SET status='ready',size=GREATEST(size,$3),duration_seconds=GREATEST(duration_seconds,$4),ended_at=COALESCE(ended_at,now())
			WHERE center=$1 AND egress_id=$2 AND status IN ('starting','recording','stopping')`,
			center, info.EgressID, size, dur)
	case "EGRESS_FAILED", "EGRESS_ABORTED":
		msg := info.Error
		if msg == "" {
			msg = "ضبط ناموفق بود"
		}
		_, _ = s.DB.ExecContext(ctx, `UPDATE online_class_recordings
			SET status='failed',error=$3,ended_at=COALESCE(ended_at,now())
			WHERE center=$1 AND egress_id=$2 AND status IN ('starting','recording','stopping')`,
			center, info.EgressID, msg)
	case "EGRESS_ENDING":
		_, _ = s.DB.ExecContext(ctx, `UPDATE online_class_recordings SET status='stopping'
			WHERE center=$1 AND egress_id=$2 AND status IN ('starting','recording')`, center, info.EgressID)
	case "EGRESS_ACTIVE", "EGRESS_STARTING":
		_, _ = s.DB.ExecContext(ctx, `UPDATE online_class_recordings SET status='recording'
			WHERE center=$1 AND egress_id=$2 AND status='starting'`, center, info.EgressID)
	}
}

// RecordingStatus reports whether recording is enabled and the active
// recording of a session, for everyone in the classroom (indicator).
func (s Store) RecordingStatus(ctx context.Context, hash []byte, center, sessionID string) (map[string]any, error) {
	u, st, err := s.gate(ctx, hash, center)
	if err != nil {
		return nil, err
	}
	room, _, _, _, _, err := s.sessionAccess(ctx, u, center, sessionID)
	if err != nil {
		return nil, err
	}
	s.syncRecordings(ctx, st, center, room)
	active, err := s.activeRecording(ctx, center, room)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"recordingEnabled": st.RecordingEnabled, "recording": active}
	return out, nil
}

// Recordings lists recordings visible to the user: admin sees all, others
// recordings of sessions they teach or attend (or started themselves).
func (s Store) Recordings(ctx context.Context, hash []byte, center string) ([]Recording, error) {
	u, st, err := s.gate(ctx, hash, center)
	if err != nil {
		return nil, err
	}
	s.syncRecordings(ctx, st, center, "")
	rows, err := s.DB.QueryContext(ctx, `SELECT `+recordingCols+` FROM online_class_recordings r
		WHERE r.center=$1 AND ($3='admin' OR r.started_by=$2
		  OR EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=r.center AND i.session_id=r.session_id AND i.account_id=$2)
		  OR EXISTS(SELECT FROM calendar_published_students st WHERE st.center=r.center AND st.session_id=r.session_id AND st.account_id=$2))
		ORDER BY r.started_at DESC LIMIT 100`, center, u.AccountID, u.Role)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Recording{}
	for rows.Next() {
		var r Recording
		if err := scanRecording(rows, &r); err != nil {
			return nil, err
		}
		r.CanDelete = u.Role == "admin" || r.startedBy == u.AccountID
		out = append(out, r)
	}
	return out, rows.Err()
}

// RecordingFile authorizes and locates a finished recording for download.
func (s Store) RecordingFile(ctx context.Context, hash []byte, center, id string) (Recording, string, error) {
	u, _, err := s.gate(ctx, hash, center)
	if err != nil {
		return Recording{}, "", err
	}
	r, err := s.recordingByID(ctx, center, id)
	if err != nil {
		return r, "", err
	}
	if r.Status != "ready" {
		return r, "", Invalid
	}
	allowed := u.Role == "admin" || r.startedBy == u.AccountID
	if !allowed && r.SessionID != "" {
		err = s.DB.QueryRowContext(ctx, `SELECT
		 EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=$1 AND i.session_id::text=$2 AND i.account_id=$3)
		 OR EXISTS(SELECT FROM calendar_published_students st WHERE st.center=$1 AND st.session_id::text=$2 AND st.account_id=$3)`,
			center, r.SessionID, u.AccountID).Scan(&allowed)
		if err != nil {
			return r, "", err
		}
	}
	if !allowed {
		return r, "", access.Denied
	}
	path := filepath.Join(recordingsDir(), filepath.Base(r.fileName))
	if _, err := os.Stat(path); err != nil {
		return r, "", NotFound
	}
	return r, path, nil
}

// DeleteRecording removes a finished/failed recording (admin or its teacher).
func (s Store) DeleteRecording(ctx context.Context, hash []byte, center, id string) error {
	u, _, err := s.gate(ctx, hash, center)
	if err != nil {
		return err
	}
	r, err := s.recordingByID(ctx, center, id)
	if err != nil {
		return err
	}
	if u.Role != "admin" && r.startedBy != u.AccountID {
		return access.Denied
	}
	if r.Status == "starting" || r.Status == "recording" || r.Status == "stopping" {
		return Invalid
	}
	if _, err := s.DB.ExecContext(ctx, `DELETE FROM online_class_recordings WHERE center=$1 AND id::text=$2`, center, id); err != nil {
		return err
	}
	_ = os.Remove(filepath.Join(recordingsDir(), filepath.Base(r.fileName)))
	return nil
}
