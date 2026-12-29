package tasks

import (
	"arezo/internal/access"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	Invalid  = errors.New("اطلاعات کار یا همکار انتخابی معتبر نیست.")
	Conflict = errors.New("کار تغییر کرده است. فهرست را به‌روز کنید.")
	Cycle    = errors.New("این ارتباط باعث وابستگی دوری می‌شود.")
	Blocked  = errors.New("ابتدا پیش‌نیازها و زیرکارهای باز را بررسی کنید.")
	uuid     = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

	accountID   = regexp.MustCompile(`^[0-9]{1,19}$`)
	checklistID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	dueTimeRe   = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
)

type Store struct{ DB *sql.DB }

type ChecklistItem struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Done  bool   `json:"done"`
}

type Change struct {
	RequestID     string          `json:"requestId"`
	ID            string          `json:"id"`
	Revision      int             `json:"revision"`
	Action        string          `json:"action"`
	Title         string          `json:"title"`
	Description   string          `json:"description"`
	Owner         string          `json:"owner"`
	Helper        string          `json:"helper"`
	Collaborators []string        `json:"collaborators"`
	Approver      string          `json:"approver"`
	Priority      string          `json:"priority"`
	Category      string          `json:"category"`
	StartDate     string          `json:"startDate"`
	Due           string          `json:"due"`
	DueTime       string          `json:"dueTime"`
	Parent        string          `json:"parent"`
	Prerequisite  string          `json:"prerequisite"`
	Status        string          `json:"status"`
	Reason        string          `json:"reason"`
	Checklist     []ChecklistItem `json:"checklist"`
	Comment       string          `json:"comment"`
	Filename      string          `json:"filename"`
	Attachment    []byte          `json:"attachment"`
}

type account struct {
	ID      int64
	Manager bool
}

// currentTask is the locked row state a move/reschedule decision needs.
type currentTask struct {
	revision     int
	status       string
	priority     string
	ownerID      int64
	approverID   int64
	hasApprover  bool
	returnReason string
	due          string
}

func authorize(ctx context.Context, tx *sql.Tx, hash []byte, center string) (account, error) {
	actor, err := access.Require(ctx, tx, hash, center, "tasks.manage")
	if err == nil {
		return account{actor.ID, true}, nil
	}
	if !errors.Is(err, access.Denied) {
		return account{}, err
	}
	actor, err = access.Require(ctx, tx, hash, center, "tasks.mine")
	return account{actor.ID, false}, err
}

// participant is the visibility predicate for a center_tasks row aliased t,
// with $manager/$actor bound to the two placeholders in order.
func participant(manager, actor string) string {
	return "(" + manager + " OR t.owner_id=" + actor + " OR t.approver_id=" + actor +
		" OR EXISTS(SELECT FROM task_collaborators c WHERE c.center=t.center AND c.task_id=t.id AND c.account_id=" + actor + "))"
}

func (s Store) List(ctx context.Context, hash []byte, center string) (json.RawMessage, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	actor, err := authorize(ctx, tx, hash, center)
	if err != nil {
		return nil, err
	}
	var raw json.RawMessage
	err = tx.QueryRowContext(ctx, `
 WITH visible AS (
    SELECT t.* FROM center_tasks t WHERE t.center=$1 AND `+participant("$2", "$3")+`
 ), perms AS (
    SELECT $2 OR EXISTS(SELECT FROM effective_permissions p WHERE p.center=$1 AND p.account_id=$3 AND p.code='calendar.publications.view') AS cal_all,
           EXISTS(SELECT FROM effective_permissions p WHERE p.center=$1 AND p.account_id=$3 AND p.code='calendar.publications.mine') AS cal_mine,
           $2 OR EXISTS(SELECT FROM effective_permissions p WHERE p.center=$1 AND p.account_id=$3 AND p.code='exams.schedule.view') AS exam_all,
           (now() AT TIME ZONE (SELECT timezone FROM centers WHERE slug=$1))::date AS today
 )
 SELECT jsonb_build_object(
 'manager',$2::boolean,'me',$3::text,'today',(SELECT today FROM perms),
 'people',COALESCE((
   SELECT jsonb_agg(jsonb_build_object('id',a.id::text,'name',a.display_name) ORDER BY a.display_name,a.id)
   FROM accounts a WHERE CASE WHEN $2 THEN EXISTS(
      SELECT FROM effective_permissions p WHERE p.center=$1 AND p.account_id=a.id AND p.code IN ('tasks.mine','tasks.manage'))
    ELSE a.id IN (SELECT owner_id FROM visible
      UNION SELECT approver_id FROM visible WHERE approver_id IS NOT NULL
      UNION SELECT c.account_id FROM task_collaborators c JOIN visible v ON v.center=c.center AND v.id=c.task_id)
    END
 ),'[]'),
 'items',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',t.id,'title',t.title,'description',t.description,'revision',t.revision,'due',t.due,'status',t.status,
    'priority',t.priority,'category',t.category,
    'startDate',coalesce(t.start_date::text,''),'dueTime',coalesce(to_char(t.due_time,'HH24:MI'),''),
    'owner',a.id::text,'ownerName',a.display_name,
    'helper',coalesce(first_collab.id::text,h.id::text,''),'helperName',coalesce(first_collab.name,h.display_name,''),
    'approver',coalesce(ap.id::text,''),'approverName',coalesce(ap.display_name,''),
    'collaborators',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.account_id::text,'name',ca.display_name) ORDER BY c.position)
       FROM task_collaborators c JOIN accounts ca ON ca.id=c.account_id WHERE c.center=t.center AND c.task_id=t.id),'[]'),
    'checklist',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.id,'title',i.title,'done',i.done) ORDER BY i.position)
       FROM task_checklist_items i WHERE i.center=t.center AND i.task_id=t.id),'[]'),
    'progress',CASE WHEN cl.total>0 THEN round(100.0*cl.completed/cl.total)::int
       WHEN kids.total>0 THEN round(100.0*kids.completed/kids.total)::int
       WHEN t.status='done' THEN 100 WHEN t.status='review' THEN 90 WHEN t.status='doing' THEN 50 ELSE 0 END,
    'returnReason',t.return_reason,
    'parent',coalesce(parent.id::text,''),'prerequisite',coalesce(pre.id::text,''),
    'blocked',coalesce(dep.status<>'done',false),
    'children',kids.total,'completed',kids.completed,
    'notes',COALESCE((SELECT jsonb_agg(jsonb_build_object('author',author.display_name,'authorId',author.id::text,'comment',n.comment,'filename',n.filename,'revision',n.revision,'createdAt',n.created_at) ORDER BY n.revision)
       FROM task_changes n JOIN accounts author ON author.id=n.actor WHERE n.center=t.center AND n.task_id=t.id AND n.action='note'),'[]')
    ) ORDER BY t.due,coalesce(t.due_time,time '23:59'),t.title,t.id)
    FROM visible t JOIN accounts a ON a.id=t.owner_id
    LEFT JOIN accounts h ON h.id=t.helper_id LEFT JOIN accounts ap ON ap.id=t.approver_id
    LEFT JOIN LATERAL (SELECT c.account_id AS id,ca.display_name AS name FROM task_collaborators c
       JOIN accounts ca ON ca.id=c.account_id WHERE c.center=t.center AND c.task_id=t.id ORDER BY c.position LIMIT 1) first_collab ON true
    LEFT JOIN visible parent ON parent.id=t.parent_id LEFT JOIN visible pre ON pre.id=t.prerequisite_id
    LEFT JOIN center_tasks dep ON dep.center=t.center AND dep.id=t.prerequisite_id
    CROSS JOIN LATERAL (SELECT count(*) total,count(*) FILTER(WHERE status='done') completed FROM center_tasks WHERE center=t.center AND parent_id=t.id) kids
    CROSS JOIN LATERAL (SELECT count(*) total,count(*) FILTER(WHERE done) completed FROM task_checklist_items WHERE center=t.center AND task_id=t.id) cl
 ),'[]'),
 'events',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',e.id,'date',e.date,'title',e.title,'kind',e.kind,'detail',e.detail) ORDER BY e.date,e.minute,e.title)
    FROM (SELECT * FROM (
      SELECT s.id::text AS id,s.session_date::text AS date,
        coalesce(nullif(s.snapshot->>'offeringTitle',''),nullif(s.snapshot->>'classTitle',''),'جلسه') AS title,
        'session' AS kind,
        concat_ws(' · ',
          CASE WHEN nullif(s.snapshot->>'offeringTitle','') IS NOT NULL THEN nullif(s.snapshot->>'classTitle','') END,
          nullif(s.snapshot->>'spaceTitle',''),
          to_char(make_time(s.start_minute/60,s.start_minute%60,0),'HH24:MI') || '–' ||
          CASE WHEN s.end_minute>=1440 THEN '24:00' ELSE to_char(make_time(s.end_minute/60,s.end_minute%60,0),'HH24:MI') END) AS detail,
        s.start_minute AS minute
      FROM calendar_published_sessions s,perms
      WHERE s.center=$1 AND s.state='scheduled'
        AND s.session_date BETWEEN perms.today-60 AND perms.today+120
        AND (perms.cal_all OR (perms.cal_mine AND (
          EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id AND i.account_id=$3)
          OR EXISTS(SELECT FROM calendar_published_students u WHERE u.center=s.center AND u.session_id=s.id AND u.account_id=$3))))
      UNION ALL
      SELECT e.id::text,e.exam_date::text,e.subject,'exam',
        concat_ws(' · ',nullif(e.class_label,''),
          to_char(make_time(e.start_minute/60,e.start_minute%60,0),'HH24:MI'),nullif(e.room,'')),
        e.start_minute
      FROM exam_schedules e,perms
      WHERE e.center=$1 AND perms.exam_all AND e.exam_date BETWEEN perms.today-60 AND perms.today+120
    ) all_events ORDER BY date,minute,title LIMIT 3000) e
 ),'[]')) FROM centers c WHERE c.slug=$1`, center, actor.Manager, actor.ID).Scan(&raw)
	return raw, err
}

func (s Store) File(ctx context.Context, hash []byte, center, id string, revision int) (string, []byte, error) {
	if !uuid.MatchString(id) || revision < 1 {
		return "", nil, Invalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return "", nil, err
	}
	defer tx.Rollback()
	actor, err := authorize(ctx, tx, hash, center)
	if err != nil {
		return "", nil, err
	}
	var name string
	var data []byte
	err = tx.QueryRowContext(ctx, `SELECT filename,attachment FROM task_changes n JOIN center_tasks t ON t.center=n.center AND t.id=n.task_id
 WHERE n.center=$1 AND n.task_id=$2 AND n.revision=$3 AND n.action='note' AND n.filename<>''
 AND octet_length(n.attachment)>0 AND `+participant("$4", "$5"), center, id, revision, actor.Manager, actor.ID).Scan(&name, &data)
	if errors.Is(err, sql.ErrNoRows) {
		err = access.Denied
	}
	return name, data, err
}

func (s Store) Save(ctx context.Context, hash []byte, center string, p Change) (string, error) {
	if !uuid.MatchString(p.RequestID) || p.Revision < 0 || (p.ID != "" && !uuid.MatchString(p.ID)) {
		return "", Invalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	actor, err := authorize(ctx, tx, hash, center)
	if err != nil {
		return "", err
	}
	// Serialize graph edits so concurrent changes cannot create a cycle together.
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext('tasks:' || $1))", center); err != nil {
		return "", err
	}
	raw, err := json.Marshal(p)
	if err != nil {
		return "", err
	}
	fingerprint := sha256.Sum256(raw)
	var previous []byte
	var id string
	err = tx.QueryRowContext(ctx, "SELECT task_id,fingerprint FROM task_changes WHERE center=$1 AND actor=$2 AND request_id=$3", center, actor.ID, p.RequestID).Scan(&id, &previous)
	if err == nil {
		if !bytes.Equal(previous, fingerprint[:]) {
			return "", Conflict
		}
		return id, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	var cur currentTask
	if p.ID != "" {
		var approver sql.NullInt64
		err = tx.QueryRowContext(ctx, `SELECT t.revision,t.status,t.priority,t.owner_id,t.approver_id,t.return_reason,t.due::text
		 FROM center_tasks t WHERE t.center=$1 AND t.id=$2 AND `+participant("$3", "$4")+` FOR UPDATE OF t`,
			center, p.ID, actor.Manager, actor.ID).
			Scan(&cur.revision, &cur.status, &cur.priority, &cur.ownerID, &approver, &cur.returnReason, &cur.due)
		if errors.Is(err, sql.ErrNoRows) {
			return "", access.Denied
		}
		if err != nil {
			return "", err
		}
		cur.approverID, cur.hasApprover = approver.Int64, approver.Valid
		if cur.revision != p.Revision {
			return "", Conflict
		}
	} else if p.Action != "save" || p.Revision != 0 {
		return "", Invalid
	}

	id = p.ID
	notify := ""
	switch p.Action {
	case "save":
		if !actor.Manager {
			return "", access.Denied
		}
		id, err = saveDefinition(ctx, tx, center, p)
	case "move":
		var plan movePlan
		plan, err = planMove(cur, p.Status, p.Reason, actor)
		if err == nil {
			notify = plan.notify
			_, err = tx.ExecContext(ctx, `UPDATE center_tasks SET status=$3,return_reason=$4,revision=revision+1 WHERE center=$1 AND id=$2`,
				center, id, plan.status, plan.returnReason)
		}
	case "note":
		p.Comment = strings.TrimSpace(p.Comment)
		if utf8.RuneCountInString(p.Comment) > 2000 || len(p.Attachment) > 2<<20 || (p.Comment == "" && len(p.Attachment) == 0) || (p.Filename == "") != (len(p.Attachment) == 0) || len(p.Filename) > 240 || strings.ContainsAny(p.Filename, "/\\\r\n") {
			return "", Invalid
		}
		notify = "task.comment"
		_, err = tx.ExecContext(ctx, `UPDATE center_tasks SET revision=revision+1 WHERE center=$1 AND id=$2`, center, id)
	case "checklist":
		if p.Checklist == nil {
			return "", Invalid
		}
		var items []ChecklistItem
		items, err = validateChecklist(p.Checklist)
		if err == nil {
			if _, err = tx.ExecContext(ctx, `UPDATE center_tasks SET revision=revision+1 WHERE center=$1 AND id=$2`, center, id); err == nil {
				err = replaceChecklist(ctx, tx, center, id, items)
			}
		}
	case "reschedule":
		if !actor.Manager && actor.ID != cur.ownerID {
			return "", access.Denied
		}
		err = reschedule(ctx, tx, center, id, p)
	default:
		return "", Invalid
	}
	if err != nil {
		return "", err
	}
	if p.Action == "save" || p.Action == "move" {
		if err = checkGraph(ctx, tx, center, id); err != nil {
			return "", err
		}
	}
	if notify != "" {
		// The revision discriminates this event from earlier ones of the
		// same kind; the actor never notifies themselves.
		if _, err = tx.ExecContext(ctx, `SELECT capture_task_message(t,$3,$4,$5) FROM center_tasks t WHERE t.center=$1 AND t.id=$2`,
			center, id, notify, strconv.Itoa(p.Revision+1), actor.ID); err != nil {
			return "", err
		}
	}
	if p.Action != "note" {
		p.Comment, p.Filename, p.Attachment = "", "", nil
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO task_changes(center,task_id,actor,request_id,fingerprint,revision,action,comment,filename,attachment)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NULLIF($10::bytea,''::bytea))`, center, id, actor.ID, p.RequestID, fingerprint[:], p.Revision+1, p.Action, p.Comment, p.Filename, p.Attachment)
	if err != nil {
		return "", err
	}
	return id, tx.Commit()
}

// reschedule moves the due date (calendar drag). A supplied startDate wins;
// otherwise an existing start date shifts by the same delta so the planned
// duration survives the drag. A new due date restarts the deadline version
// and the reminder/overdue flags.
func reschedule(ctx context.Context, tx *sql.Tx, center, id string, p Change) error {
	due, err := parseDate(p.Due)
	if err != nil {
		return Invalid
	}
	start := strings.TrimSpace(p.StartDate)
	if start != "" {
		startDate, err := parseDate(start)
		if err != nil || startDate.After(due) {
			return Invalid
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE center_tasks SET due=$3::date,
	 start_date=CASE WHEN $4<>'' THEN $4::date WHEN start_date IS NULL THEN NULL ELSE start_date+($3::date-due) END,
	 revision=revision+1,
	 deadline_version=deadline_version+CASE WHEN due<>$3::date THEN 1 ELSE 0 END,
	 overdue_recorded=overdue_recorded AND due=$3::date,
	 reminder_24h_recorded=reminder_24h_recorded AND due=$3::date,
	 reminder_1h_recorded=reminder_1h_recorded AND due=$3::date
	 WHERE center=$1 AND id=$2`, center, id, p.Due, start)
	return err
}

type definition struct {
	title         string
	priority      string
	category      string
	startDate     string
	dueTime       string
	approver      string
	collaborators []string
	checklist     []ChecklistItem
	checklistSet  bool
}

// normalizeDefinition validates and cleans a save payload without the DB:
// priority/category/dates/due time, collaborator dedupe with the owner
// excluded, and the checklist when one was supplied.
func normalizeDefinition(p Change) (definition, error) {
	d := definition{
		title:     strings.TrimSpace(p.Title),
		priority:  strings.TrimSpace(p.Priority),
		category:  strings.TrimSpace(p.Category),
		startDate: strings.TrimSpace(p.StartDate),
		dueTime:   strings.TrimSpace(p.DueTime),
		approver:  strings.TrimSpace(p.Approver),
	}
	if d.priority == "" {
		d.priority = "normal"
	}
	due, err := parseDate(p.Due)
	if err != nil || d.title == "" || utf8.RuneCountInString(d.title) > 160 ||
		utf8.RuneCountInString(p.Description) > 4000 || utf8.RuneCountInString(d.category) > 60 ||
		!accountID.MatchString(p.Owner) {
		return d, Invalid
	}
	switch d.priority {
	case "urgent", "important", "normal":
	default:
		return d, Invalid
	}
	if d.startDate != "" {
		start, err := parseDate(d.startDate)
		if err != nil || start.After(due) {
			return d, Invalid
		}
	}
	if d.dueTime != "" && !dueTimeRe.MatchString(d.dueTime) {
		return d, Invalid
	}
	if d.approver != "" && !accountID.MatchString(d.approver) {
		return d, Invalid
	}
	if d.collaborators, err = normalizeCollaborators(p.Owner, p.Collaborators, p.Helper); err != nil {
		return d, err
	}
	if p.Checklist != nil {
		d.checklistSet = true
		if d.checklist, err = validateChecklist(p.Checklist); err != nil {
			return d, err
		}
	}
	return d, nil
}

// normalizeCollaborators dedupes preserving order and drops the owner.
// A nil list falls back to the legacy single helper field.
func normalizeCollaborators(owner string, collaborators []string, helper string) ([]string, error) {
	if collaborators == nil && strings.TrimSpace(helper) != "" {
		collaborators = []string{helper}
	}
	out := []string{}
	seen := map[string]bool{}
	for _, member := range collaborators {
		member = strings.TrimSpace(member)
		if member == "" || member == owner || seen[member] {
			continue
		}
		if !accountID.MatchString(member) {
			return nil, Invalid
		}
		seen[member] = true
		out = append(out, member)
	}
	if len(out) > 20 {
		return nil, Invalid
	}
	return out, nil
}

func validateChecklist(items []ChecklistItem) ([]ChecklistItem, error) {
	if len(items) > 50 {
		return nil, Invalid
	}
	out := make([]ChecklistItem, 0, len(items))
	seen := map[string]bool{}
	for _, item := range items {
		item.ID = strings.TrimSpace(item.ID)
		item.Title = strings.TrimSpace(item.Title)
		if item.Title == "" || utf8.RuneCountInString(item.Title) > 160 {
			return nil, Invalid
		}
		if item.ID != "" {
			if !checklistID.MatchString(item.ID) || seen[item.ID] {
				return nil, Invalid
			}
			seen[item.ID] = true
		}
		out = append(out, item)
	}
	return out, nil
}

func parseDate(value string) (time.Time, error) {
	date, err := time.Parse(time.DateOnly, strings.TrimSpace(value))
	if err != nil || date.Year() < 1922 || date.Year() > 2221 {
		return time.Time{}, Invalid
	}
	return date, nil
}

// progressPercent mirrors the SQL formula in List: checklist first, then
// completed children, then a coarse status fallback.
func progressPercent(checklistDone, checklistTotal, childrenDone, childrenTotal int, status string) int {
	percent := func(done, total int) int {
		return int(float64(done)*100/float64(total) + 0.5)
	}
	switch {
	case checklistTotal > 0:
		return percent(checklistDone, checklistTotal)
	case childrenTotal > 0:
		return percent(childrenDone, childrenTotal)
	case status == "done":
		return 100
	case status == "review":
		return 90
	case status == "doing":
		return 50
	default:
		return 0
	}
}

type movePlan struct {
	status       string
	notify       string
	returnReason string
}

// planMove resolves a requested status against the approval workflow.
// Important/urgent tasks need the approver (or a manager) to finish: anyone
// else moving one to done sends it to review instead. Only the approver or
// a manager resolves review, and returning requires a reason.
func planMove(cur currentTask, requested, reason string, actor account) (movePlan, error) {
	switch requested {
	case "todo", "doing", "review", "done":
	default:
		return movePlan{}, Invalid
	}
	reason = strings.TrimSpace(reason)
	if utf8.RuneCountInString(reason) > 1000 {
		return movePlan{}, Invalid
	}
	plan := movePlan{status: requested, returnReason: cur.returnReason}
	if requested == cur.status {
		return plan, nil
	}
	approver := actor.Manager || (cur.hasApprover && cur.approverID == actor.ID)
	switch {
	case cur.status == "review" && requested == "done":
		if !approver {
			return movePlan{}, access.Denied
		}
		plan.notify, plan.returnReason = "task.approved", ""
	case cur.status == "review" && (requested == "doing" || requested == "todo"):
		if !approver {
			return movePlan{}, access.Denied
		}
		if reason == "" {
			return movePlan{}, Invalid
		}
		plan.notify, plan.returnReason = "task.returned", reason
	case requested == "done" && cur.priority != "normal" && !approver:
		plan.status, plan.notify, plan.returnReason = "review", "task.review", ""
	case requested == "review":
		plan.notify, plan.returnReason = "task.review", ""
	case requested == "done":
		plan.returnReason = ""
	}
	return plan, nil
}

func saveDefinition(ctx context.Context, tx *sql.Tx, center string, p Change) (string, error) {
	d, err := normalizeDefinition(p)
	if err != nil {
		return "", err
	}
	for _, link := range []string{p.Parent, p.Prerequisite} {
		if link == "" {
			continue
		}
		if !uuid.MatchString(link) {
			return "", Invalid
		}
		var exists bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM center_tasks WHERE center=$1 AND id=$2)", center, link).Scan(&exists); err != nil {
			return "", err
		}
		if !exists {
			return "", Invalid
		}
	}
	// Owner, collaborators and approver must all be task-eligible.
	members := []string{p.Owner}
	members = append(members, d.collaborators...)
	if d.approver != "" && d.approver != p.Owner {
		already := false
		for _, member := range d.collaborators {
			already = already || member == d.approver
		}
		if !already {
			members = append(members, d.approver)
		}
	}
	var eligible int
	if err = tx.QueryRowContext(ctx, `SELECT count(DISTINCT account_id) FROM effective_permissions
	 WHERE center=$1 AND account_id::text=ANY(string_to_array($2,',')) AND code IN ('tasks.manage','tasks.mine')`,
		center, strings.Join(members, ",")).Scan(&eligible); err != nil {
		return "", err
	}
	if eligible != len(members) {
		return "", Invalid
	}

	helper := ""
	if len(d.collaborators) > 0 {
		helper = d.collaborators[0]
	}
	assignmentChanged := p.ID == ""
	deadlineChanged := false
	if p.ID != "" {
		var oldOwner int64
		var oldApprover sql.NullInt64
		var oldDue, oldDueTime, oldCollaborators string
		if err = tx.QueryRowContext(ctx, `SELECT t.owner_id,t.approver_id,t.due::text,
		 coalesce(to_char(t.due_time,'HH24:MI'),''),
		 coalesce((SELECT string_agg(c.account_id::text,',' ORDER BY c.position) FROM task_collaborators c WHERE c.center=t.center AND c.task_id=t.id),'')
		 FROM center_tasks t WHERE t.center=$1 AND t.id=$2`, center, p.ID).
			Scan(&oldOwner, &oldApprover, &oldDue, &oldDueTime, &oldCollaborators); err != nil {
			return "", err
		}
		approver := ""
		if oldApprover.Valid {
			approver = strconv.FormatInt(oldApprover.Int64, 10)
		}
		assignmentChanged = strconv.FormatInt(oldOwner, 10) != p.Owner ||
			approver != d.approver || oldCollaborators != strings.Join(d.collaborators, ",")
		// A new audience or a new deadline both restart overdue/reminders
		// so the new participants are not silently past the deadline.
		deadlineChanged = assignmentChanged || oldDue != p.Due || oldDueTime != d.dueTime
	}

	var id string
	args := []any{center, d.title, p.Description, p.Owner, helper, p.Due, p.Parent, p.Prerequisite,
		d.priority, d.category, d.startDate, d.dueTime, d.approver}
	if p.ID == "" {
		err = tx.QueryRowContext(ctx, `INSERT INTO center_tasks(center,title,description,owner_id,helper_id,due,parent_id,prerequisite_id,priority,category,start_date,due_time,approver_id)
   VALUES($1,$2,$3,$4,NULLIF($5,'')::bigint,$6,NULLIF($7,'')::uuid,NULLIF($8,'')::uuid,$9,$10,NULLIF($11,'')::date,NULLIF($12,'')::time,NULLIF($13,'')::bigint) RETURNING id`, args...).Scan(&id)
	} else {
		err = tx.QueryRowContext(ctx, `UPDATE center_tasks SET title=$2,description=$3,owner_id=$4,helper_id=NULLIF($5,'')::bigint,
   due=$6,parent_id=NULLIF($7,'')::uuid,prerequisite_id=NULLIF($8,'')::uuid,priority=$9,category=$10,
   start_date=NULLIF($11,'')::date,due_time=NULLIF($12,'')::time,approver_id=NULLIF($13,'')::bigint,revision=revision+1,
   assignment=assignment+CASE WHEN $15 THEN 1 ELSE 0 END,
   deadline_version=deadline_version+CASE WHEN $16 THEN 1 ELSE 0 END,
   overdue_recorded=overdue_recorded AND NOT $16,
   reminder_24h_recorded=reminder_24h_recorded AND NOT $16,
   reminder_1h_recorded=reminder_1h_recorded AND NOT $16
   WHERE center=$1 AND id=$14 RETURNING id`, append(args, p.ID, assignmentChanged, deadlineChanged)...).Scan(&id)
	}
	if err != nil {
		return "", err
	}
	if err = replaceCollaborators(ctx, tx, center, id, d.collaborators); err != nil {
		return "", err
	}
	if d.checklistSet {
		if err = replaceChecklist(ctx, tx, center, id, d.checklist); err != nil {
			return "", err
		}
	}
	if assignmentChanged {
		// The assignment trigger already captured owner/approver; capturing
		// again after the collaborator rows exist merges them into the
		// same event (see capture_task_message in migration 074).
		if _, err = tx.ExecContext(ctx, `SELECT capture_task_message(t,'task.assigned') FROM center_tasks t WHERE t.center=$1 AND t.id=$2`, center, id); err != nil {
			return "", err
		}
	}
	return id, nil
}

func replaceCollaborators(ctx context.Context, tx *sql.Tx, center, id string, collaborators []string) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM task_collaborators WHERE center=$1 AND task_id=$2`, center, id); err != nil {
		return err
	}
	for position, member := range collaborators {
		if _, err := tx.ExecContext(ctx, `INSERT INTO task_collaborators(center,task_id,account_id,position) VALUES($1,$2,$3,$4)`,
			center, id, member, position); err != nil {
			return err
		}
	}
	return nil
}

func replaceChecklist(ctx context.Context, tx *sql.Tx, center, id string, items []ChecklistItem) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM task_checklist_items WHERE center=$1 AND task_id=$2`, center, id); err != nil {
		return err
	}
	for position, item := range items {
		if item.ID == "" {
			raw := make([]byte, 16)
			if _, err := rand.Read(raw); err != nil {
				return err
			}
			item.ID = hex.EncodeToString(raw)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO task_checklist_items(center,task_id,id,position,title,done) VALUES($1,$2,$3,$4,$5,$6)`,
			center, id, item.ID, position, item.Title, item.Done); err != nil {
			return err
		}
	}
	return nil
}

func checkGraph(ctx context.Context, tx *sql.Tx, center, id string) error {
	var cycle, blocked bool
	err := tx.QueryRowContext(ctx, `WITH RECURSIVE edges(src,dst) AS (
   SELECT id,prerequisite_id FROM center_tasks WHERE center=$1 AND prerequisite_id IS NOT NULL
   UNION ALL SELECT parent_id,id FROM center_tasks WHERE center=$1 AND parent_id IS NOT NULL
 ), reachable(node) AS (
   SELECT dst FROM edges WHERE src=$2 UNION SELECT dst FROM edges JOIN reachable ON src=node
 )
 SELECT EXISTS(SELECT FROM reachable WHERE node=$2),
 EXISTS(SELECT FROM center_tasks t JOIN center_tasks pre ON pre.center=t.center
    AND ((pre.id=t.prerequisite_id AND t.status<>'todo') OR (pre.parent_id=t.id AND t.status IN ('done','review')))
    WHERE t.center=$1 AND pre.status<>'done')`, center, id).Scan(&cycle, &blocked)
	if err != nil {
		return err
	}
	if cycle {
		return Cycle
	}
	if blocked {
		return Blocked
	}
	return nil
}

// Overdue is the worker sweep: 24h and 1h reminders before the due
// datetime (due date + dueTime, default 23:59 center time), then the
// overdue escalation. Each fires once per deadline_version via its flag;
// capture targets owner, collaborators and approver, and the rule's
// configured audiences/channels decide who actually receives what.
func (s Store) Overdue(ctx context.Context) error {
	dueAt := "((t.due+COALESCE(t.due_time,time '23:59')) AT TIME ZONE c.timezone)"
	sweep := func(flag, window, capture string) string {
		return `WITH due AS (
  SELECT t.center,t.id FROM center_tasks t JOIN centers c ON c.slug=t.center
  WHERE NOT t.` + flag + ` AND t.status<>'done' AND ` + window + `
  ORDER BY t.due LIMIT 50 FOR UPDATE OF t SKIP LOCKED
 ), updated AS (
  UPDATE center_tasks t SET ` + flag + `=true FROM due WHERE t.center=due.center AND t.id=due.id RETURNING t AS task
 ) SELECT ` + capture + ` FROM updated`
	}
	statements := []string{
		sweep("reminder_24h_recorded",
			"now() >= "+dueAt+"-interval '24 hours' AND now() < "+dueAt+"-interval '1 hour'",
			"capture_task_message(task,'task.reminder',(task).deadline_version::text || ':24h',NULL)"),
		sweep("reminder_1h_recorded",
			"now() >= "+dueAt+"-interval '1 hour' AND now() < "+dueAt,
			"capture_task_message(task,'task.reminder',(task).deadline_version::text || ':1h',NULL)"),
		sweep("overdue_recorded",
			"now() >= "+dueAt,
			"capture_task_message(task,'task.overdue')"),
	}
	var first error
	for _, statement := range statements {
		if _, err := s.DB.ExecContext(ctx, statement); err != nil && first == nil {
			first = err
		}
	}
	return first
}
