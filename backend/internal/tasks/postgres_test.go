package tasks

import (
	"arezo/internal/access"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strconv"
	"testing"
	"time"

	_ "github.com/lib/pq"
)

// TestTasksWorkflowPostgres exercises the whole workflow against a real
// database: approval moves, checklist, reschedule, visibility, calendar
// events and notification capture. Gated like the notifications suite.
func TestTasksWorkflowPostgres(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx := context.Background()
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = migrations.Apply(ctx, db, true); err != nil {
		t.Fatal(err)
	}
	var suffix string
	if err = db.QueryRow("SELECT gen_random_uuid()::text").Scan(&suffix); err != nil {
		t.Fatal(err)
	}
	center := "tasks-" + suffix
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز آزمایشی کارها','',98)", center)

	people := map[string]struct {
		id   int64
		hash []byte
	}{}
	for name, role := range map[string]string{
		"manager": "admin", "owner": "teacher", "collab": "teacher",
		"approver": "deputy", "outsider": "teacher",
	} {
		var id int64
		username := center + "-" + name
		if err = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$2,'test') RETURNING id",
			username, name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,$3)", id, center, role)
		hash := sha256.Sum256([]byte(username))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
			hash[:], id, center)
		people[name] = struct {
			id   int64
			hash []byte
		}{id, hash[:]}
	}
	idOf := func(name string) string { return strconv.FormatInt(people[name].id, 10) }

	// Enable every task rule so capture is observable.
	config := `{"enabled":true,"channels":["inapp"],"audiences":["owner","helper","approver"],` +
		`"title":"{event}","body":"{event}","sms":"{event}","attendanceStatuses":[],` +
		`"weekdays":[0,1,2,3,4,5,6],"expireHours":48,"maxAttempts":3,"delayMinutes":0,"quietStart":0,"quietEnd":0}`
	for _, kind := range []string{"task.assigned", "task.overdue", "task.reminder", "task.review",
		"task.approved", "task.returned", "task.comment"} {
		exec("INSERT INTO notification_rules(center,kind,revision,config,updated_by) VALUES($1,$2,1,$3,$4)",
			center, kind, config, people["manager"].id)
	}

	loc, _ := time.LoadLocation("Asia/Tehran")
	today := time.Now().In(loc)
	day := func(offset int) string { return today.AddDate(0, 0, offset).Format(time.DateOnly) }
	exec(`INSERT INTO exam_schedules(center,term,subject,class_label,exam_date,start_minute,duration,room,created_by)
	 VALUES($1,'first','ریاضی','دهم الف',$2,480,90,'سالن ۱',$3)`, center, day(1), people["manager"].id)

	store := Store{DB: db}
	seq := 0
	save := func(actor string, change Change) (string, error) {
		seq++
		change.RequestID = fmt.Sprintf("00000000-0000-4000-8000-%012d", seq)
		return store.Save(ctx, people[actor].hash, center, change)
	}
	mustSave := func(actor string, change Change) string {
		t.Helper()
		id, err := save(actor, change)
		if err != nil {
			t.Fatalf("%s %s: %v", actor, change.Action, err)
		}
		return id
	}
	targets := func(taskID, kind string) map[string]bool {
		t.Helper()
		rows, err := db.Query(`SELECT n.audience FROM notification_events e
		 JOIN notification_targets n ON n.event_id=e.id
		 WHERE e.center=$1 AND e.entity_id=$2 AND e.kind=$3`, center, taskID, kind)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		out := map[string]bool{}
		for rows.Next() {
			var audience string
			if err = rows.Scan(&audience); err != nil {
				t.Fatal(err)
			}
			out[audience] = true
		}
		return out
	}
	statusOf := func(taskID string) string {
		t.Helper()
		var status string
		if err := db.QueryRow("SELECT status FROM center_tasks WHERE center=$1 AND id=$2", center, taskID).Scan(&status); err != nil {
			t.Fatal(err)
		}
		return status
	}

	// Manager creates an important task with collaborator, approver, checklist.
	task := mustSave("manager", Change{
		Action: "save", Title: "گزارش ماهانه", Owner: idOf("owner"),
		Collaborators: []string{idOf("collab")}, Approver: idOf("approver"),
		Priority: "important", Category: "اداری", StartDate: day(0), Due: day(1), DueTime: "10:00",
		Checklist: []ChecklistItem{{ID: "a", Title: "گردآوری", Done: true}, {ID: "b", Title: "بازبینی"}},
	})
	if got := targets(task, "task.assigned"); !got["owner"] || !got["helper"] || !got["approver"] {
		t.Fatalf("assigned targets=%v", got)
	}

	type listItem struct {
		ID            string `json:"id"`
		Status        string `json:"status"`
		Priority      string `json:"priority"`
		Category      string `json:"category"`
		StartDate     string `json:"startDate"`
		DueTime       string `json:"dueTime"`
		Helper        string `json:"helper"`
		Approver      string `json:"approver"`
		ApproverName  string `json:"approverName"`
		Progress      int    `json:"progress"`
		ReturnReason  string `json:"returnReason"`
		Collaborators []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"collaborators"`
		Checklist []ChecklistItem `json:"checklist"`
	}
	type listOut struct {
		Manager bool   `json:"manager"`
		Me      string `json:"me"`
		Today   string `json:"today"`
		People  []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"people"`
		Items  []listItem `json:"items"`
		Events []struct {
			ID     string `json:"id"`
			Date   string `json:"date"`
			Title  string `json:"title"`
			Kind   string `json:"kind"`
			Detail string `json:"detail"`
		} `json:"events"`
	}
	list := func(actor string) listOut {
		t.Helper()
		raw, err := store.List(ctx, people[actor].hash, center)
		if err != nil {
			t.Fatal(err)
		}
		var out listOut
		if err = json.Unmarshal(raw, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	find := func(out listOut, id string) *listItem {
		for i := range out.Items {
			if out.Items[i].ID == id {
				return &out.Items[i]
			}
		}
		return nil
	}

	out := list("owner")
	if out.Me != idOf("owner") || out.Manager || out.Today != day(0) {
		t.Fatalf("list header=%+v", out)
	}
	item := find(out, task)
	if item == nil || item.Priority != "important" || item.Category != "اداری" ||
		item.StartDate != day(0) || item.DueTime != "10:00" || item.Helper != idOf("collab") ||
		item.Approver != idOf("approver") || item.ApproverName != "approver" ||
		len(item.Collaborators) != 1 || len(item.Checklist) != 2 || item.Progress != 50 {
		t.Fatalf("item=%+v", item)
	}
	examSeen := false
	for _, event := range out.Events {
		examSeen = examSeen || (event.Kind == "exam" && event.Title == "ریاضی" && event.Date == day(1))
	}
	if !examSeen {
		t.Fatalf("exam event missing: %+v", out.Events)
	}
	if out = list("outsider"); len(out.Items) != 0 || len(out.People) != 0 {
		t.Fatalf("outsider sees tasks: %+v", out)
	}
	if out = list("manager"); !out.Manager || len(out.People) < 5 || find(out, task) == nil {
		t.Fatalf("manager list=%+v", out)
	}

	// Owner finishing an important task lands in review, not done.
	mustSave("owner", Change{Action: "move", ID: task, Revision: 1, Status: "doing"})
	mustSave("owner", Change{Action: "move", ID: task, Revision: 2, Status: "done"})
	if statusOf(task) != "review" {
		t.Fatalf("status=%s want review", statusOf(task))
	}
	if got := targets(task, "task.review"); got["owner"] || !got["helper"] || !got["approver"] {
		t.Fatalf("review targets=%v (actor must be excluded)", got)
	}
	if _, err = save("owner", Change{Action: "move", ID: task, Revision: 3, Status: "done"}); !errors.Is(err, access.Denied) {
		t.Fatalf("owner self-approve err=%v", err)
	}
	if _, err = save("approver", Change{Action: "move", ID: task, Revision: 3, Status: "doing"}); !errors.Is(err, Invalid) {
		t.Fatalf("return without reason err=%v", err)
	}
	mustSave("approver", Change{Action: "move", ID: task, Revision: 3, Status: "doing", Reason: "بخش دوم ناقص است"})
	if item = find(list("owner"), task); item == nil || item.ReturnReason != "بخش دوم ناقص است" {
		t.Fatalf("return reason=%+v", item)
	}
	if got := targets(task, "task.returned"); !got["owner"] || !got["helper"] || got["approver"] {
		t.Fatalf("returned targets=%v", got)
	}

	// Collaborator completes the checklist; progress follows.
	mustSave("collab", Change{Action: "checklist", ID: task, Revision: 4, Checklist: []ChecklistItem{
		{ID: "a", Title: "گردآوری", Done: true}, {ID: "b", Title: "بازبینی", Done: true}}})
	if item = find(list("owner"), task); item == nil || item.Progress != 100 {
		t.Fatalf("progress=%+v", item)
	}

	// Resubmit and approve.
	mustSave("owner", Change{Action: "move", ID: task, Revision: 5, Status: "done"})
	mustSave("approver", Change{Action: "move", ID: task, Revision: 6, Status: "done"})
	if statusOf(task) != "done" {
		t.Fatalf("status=%s want done", statusOf(task))
	}
	if got := targets(task, "task.approved"); !got["owner"] || !got["helper"] || got["approver"] {
		t.Fatalf("approved targets=%v", got)
	}
	var reviewCurrent bool
	if err = db.QueryRow(`SELECT notification_event_current(id) FROM notification_events
	 WHERE center=$1 AND entity_id=$2 AND kind='task.review' ORDER BY created_at DESC LIMIT 1`,
		center, task).Scan(&reviewCurrent); err != nil || reviewCurrent {
		t.Fatalf("stale review event current=%v err=%v", reviewCurrent, err)
	}

	// Comment with attachment: actor excluded, approver can read the file.
	mustSave("collab", Change{Action: "note", ID: task, Revision: 7, Comment: "پیوست شد",
		Filename: "report.txt", Attachment: []byte("hello")})
	if got := targets(task, "task.comment"); !got["owner"] || got["helper"] || !got["approver"] {
		t.Fatalf("comment targets=%v", got)
	}
	if _, data, err := store.File(ctx, people["approver"].hash, center, task, 8); err != nil || string(data) != "hello" {
		t.Fatalf("approver file=%q err=%v", data, err)
	}
	if _, _, err := store.File(ctx, people["outsider"].hash, center, task, 8); !errors.Is(err, access.Denied) {
		t.Fatalf("outsider file err=%v", err)
	}

	// Normal tasks finish directly; children/prerequisites block review+done.
	parent := mustSave("manager", Change{Action: "save", Title: "والد", Owner: idOf("owner"), Due: day(2)})
	child := mustSave("manager", Change{Action: "save", Title: "زیرکار", Owner: idOf("owner"), Due: day(2), Parent: parent})
	if _, err = save("owner", Change{Action: "move", ID: parent, Revision: 1, Status: "done"}); !errors.Is(err, Blocked) {
		t.Fatalf("parent done with open child err=%v", err)
	}
	if _, err = save("owner", Change{Action: "move", ID: parent, Revision: 1, Status: "review"}); !errors.Is(err, Blocked) {
		t.Fatalf("parent review with open child err=%v", err)
	}
	dependent := mustSave("manager", Change{Action: "save", Title: "وابسته", Owner: idOf("owner"), Due: day(2), Prerequisite: child})
	if _, err = save("owner", Change{Action: "move", ID: dependent, Revision: 1, Status: "doing"}); !errors.Is(err, Blocked) {
		t.Fatalf("dependent doing before prerequisite err=%v", err)
	}
	mustSave("owner", Change{Action: "move", ID: child, Revision: 1, Status: "done"})
	mustSave("owner", Change{Action: "move", ID: parent, Revision: 1, Status: "done"})
	if statusOf(parent) != "done" {
		t.Fatalf("normal parent status=%s", statusOf(parent))
	}

	// Reschedule: owner and manager only, start date shifts with the drag.
	drag := mustSave("manager", Change{Action: "save", Title: "جابه‌جایی", Owner: idOf("owner"),
		Collaborators: []string{idOf("collab")}, StartDate: day(1), Due: day(3)})
	if _, err = save("collab", Change{Action: "reschedule", ID: drag, Revision: 1, Due: day(5)}); !errors.Is(err, access.Denied) {
		t.Fatalf("collaborator reschedule err=%v", err)
	}
	mustSave("owner", Change{Action: "reschedule", ID: drag, Revision: 1, Due: day(5)})
	var startDate, dueDate string
	if err = db.QueryRow("SELECT start_date::text,due::text FROM center_tasks WHERE center=$1 AND id=$2",
		center, drag).Scan(&startDate, &dueDate); err != nil || startDate != day(3) || dueDate != day(5) {
		t.Fatalf("rescheduled start=%s due=%s err=%v", startDate, dueDate, err)
	}

	// Overdue escalation includes the approver; the 1h reminder fires once.
	late := mustSave("manager", Change{Action: "save", Title: "گذشته", Owner: idOf("owner"),
		Approver: idOf("approver"), Priority: "urgent", Due: day(-1)})
	soon := time.Now().In(loc).Add(30 * time.Minute)
	reminder := mustSave("manager", Change{Action: "save", Title: "نزدیک", Owner: idOf("owner"),
		Due: soon.Format(time.DateOnly), DueTime: soon.Format("15:04")})
	if err = store.Overdue(ctx); err != nil {
		t.Fatal(err)
	}
	if got := targets(late, "task.overdue"); !got["owner"] || !got["approver"] {
		t.Fatalf("overdue targets=%v", got)
	}
	var reminderEvents int
	if err = db.QueryRow(`SELECT count(*) FROM notification_events WHERE center=$1 AND entity_id=$2
	 AND kind='task.reminder' AND source_key LIKE '%:1h'`, center, reminder).Scan(&reminderEvents); err != nil || reminderEvents != 1 {
		t.Fatalf("1h reminder events=%d err=%v", reminderEvents, err)
	}
	if err = store.Overdue(ctx); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(`SELECT count(*) FROM notification_events WHERE center=$1 AND entity_id=$2
	 AND kind='task.reminder'`, center, reminder).Scan(&reminderEvents); err != nil || reminderEvents != 1 {
		t.Fatalf("reminder refired: events=%d err=%v", reminderEvents, err)
	}
}
