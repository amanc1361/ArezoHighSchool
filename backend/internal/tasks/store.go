package tasks

import (
	"arezo/internal/access"
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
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
)

type Store struct{ DB *sql.DB }
type Change struct {
	RequestID    string `json:"requestId"`
	ID           string `json:"id"`
	Revision     int    `json:"revision"`
	Action       string `json:"action"`
	Title        string `json:"title"`
	Description  string `json:"description"`
	Owner        string `json:"owner"`
	Helper       string `json:"helper"`
	Parent       string `json:"parent"`
	Prerequisite string `json:"prerequisite"`
	Due          string `json:"due"`
	Status       string `json:"status"`
	Comment      string `json:"comment"`
	Filename     string `json:"filename"`
	Attachment   []byte `json:"attachment"`
}

type account struct {
	ID      int64
	Manager bool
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
    SELECT * FROM center_tasks WHERE center=$1 AND ($2 OR owner_id=$3 OR helper_id=$3)
 )
 SELECT jsonb_build_object(
 'manager',$2::boolean,'today',(now() AT TIME ZONE c.timezone)::date,
 'people',CASE WHEN $2 THEN COALESCE((
   SELECT jsonb_agg(jsonb_build_object('id',a.id::text,'name',a.display_name) ORDER BY a.display_name,a.id)
   FROM accounts a WHERE EXISTS(SELECT FROM effective_permissions p WHERE p.center=$1 AND p.account_id=a.id AND p.code IN ('tasks.mine','tasks.manage'))
 ),'[]') ELSE '[]' END,
 'items',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',t.id,'title',t.title,'description',t.description,'revision',t.revision,'due',t.due,'status',t.status,
    'owner',a.id::text,'ownerName',a.display_name,'helper',coalesce(h.id::text,''),'helperName',coalesce(h.display_name,''),
    'parent',coalesce(parent.id::text,''),'prerequisite',coalesce(pre.id::text,''),
    'blocked',coalesce(dep.status<>'done',false),
    'children',kids.total,'completed',kids.completed,
    'notes',COALESCE((SELECT jsonb_agg(jsonb_build_object('author',author.display_name,'comment',n.comment,'filename',n.filename,'revision',n.revision,'createdAt',n.created_at) ORDER BY n.revision)
       FROM task_changes n JOIN accounts author ON author.id=n.actor WHERE n.center=t.center AND n.task_id=t.id AND n.action='note'),'[]')
    ) ORDER BY t.due,t.title,t.id)
    FROM visible t JOIN accounts a ON a.id=t.owner_id LEFT JOIN accounts h ON h.id=t.helper_id
    LEFT JOIN visible parent ON parent.id=t.parent_id LEFT JOIN visible pre ON pre.id=t.prerequisite_id
    LEFT JOIN center_tasks dep ON dep.center=t.center AND dep.id=t.prerequisite_id
    CROSS JOIN LATERAL (SELECT count(*) total,count(*) FILTER(WHERE status='done') completed FROM center_tasks WHERE center=t.center AND parent_id=t.id) kids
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
 AND octet_length(n.attachment)>0 AND ($4 OR t.owner_id=$5 OR t.helper_id=$5)`, center, id, revision, actor.Manager, actor.ID).Scan(&name, &data)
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
	if p.ID != "" {
		var version int
		err = tx.QueryRowContext(ctx, `SELECT revision FROM center_tasks WHERE center=$1 AND id=$2 AND ($3 OR owner_id=$4 OR helper_id=$4) FOR UPDATE`, center, p.ID, actor.Manager, actor.ID).Scan(&version)
		if errors.Is(err, sql.ErrNoRows) {
			return "", access.Denied
		}
		if err != nil {
			return "", err
		}
		if version != p.Revision {
			return "", Conflict
		}
	} else if p.Action != "save" || p.Revision != 0 {
		return "", Invalid
	}

	id = p.ID
	switch p.Action {
	case "save":
		if !actor.Manager {
			return "", access.Denied
		}
		id, err = saveDefinition(ctx, tx, center, p)
	case "move":
		if p.Status != "todo" && p.Status != "doing" && p.Status != "done" {
			return "", Invalid
		}
		_, err = tx.ExecContext(ctx, `UPDATE center_tasks SET status=$3,revision=revision+1 WHERE center=$1 AND id=$2`, center, id, p.Status)
	case "note":
		p.Comment = strings.TrimSpace(p.Comment)
		if utf8.RuneCountInString(p.Comment) > 2000 || len(p.Attachment) > 2<<20 || (p.Comment == "" && len(p.Attachment) == 0) || (p.Filename == "") != (len(p.Attachment) == 0) || len(p.Filename) > 240 || strings.ContainsAny(p.Filename, "/\\\r\n") {
			return "", Invalid
		}
		_, err = tx.ExecContext(ctx, `UPDATE center_tasks SET revision=revision+1 WHERE center=$1 AND id=$2`, center, id)
	default:
		return "", Invalid
	}
	if err != nil {
		return "", err
	}
	if p.Action != "note" {
		p.Comment, p.Filename, p.Attachment = "", "", nil
		if err = checkGraph(ctx, tx, center, id); err != nil {
			return "", err
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO task_changes(center,task_id,actor,request_id,fingerprint,revision,action,comment,filename,attachment)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NULLIF($10::bytea,''::bytea))`, center, id, actor.ID, p.RequestID, fingerprint[:], p.Revision+1, p.Action, p.Comment, p.Filename, p.Attachment)
	if err != nil {
		return "", err
	}
	return id, tx.Commit()
}

func saveDefinition(ctx context.Context, tx *sql.Tx, center string, p Change) (string, error) {
	p.Title = strings.TrimSpace(p.Title)
	due, err := time.Parse(time.DateOnly, p.Due)
	if err != nil || due.Year() < 1922 || due.Year() > 2221 || p.Title == "" || utf8.RuneCountInString(p.Title) > 160 || utf8.RuneCountInString(p.Description) > 4000 || p.Owner == "" || p.Owner == p.Helper {
		return "", Invalid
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
	for _, member := range []string{p.Owner, p.Helper} {
		if member == "" {
			continue
		}
		var ok bool
		err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM effective_permissions WHERE center=$1 AND account_id::text=$2 AND code IN ('tasks.manage','tasks.mine'))`, center, member).Scan(&ok)
		if err != nil {
			return "", err
		}
		if !ok {
			return "", Invalid
		}
	}
	var id string
	args := []any{center, p.Title, p.Description, p.Owner, p.Helper, p.Due, p.Parent, p.Prerequisite}
	if p.ID == "" {
		err = tx.QueryRowContext(ctx, `INSERT INTO center_tasks(center,title,description,owner_id,helper_id,due,parent_id,prerequisite_id)
   VALUES($1,$2,$3,$4,NULLIF($5,'')::bigint,$6,NULLIF($7,'')::uuid,NULLIF($8,'')::uuid) RETURNING id`, args...).Scan(&id)
	} else {
		err = tx.QueryRowContext(ctx, `UPDATE center_tasks SET title=$2,description=$3,owner_id=$4,helper_id=NULLIF($5,'')::bigint,
   due=$6,parent_id=NULLIF($7,'')::uuid,prerequisite_id=NULLIF($8,'')::uuid,revision=revision+1,
   assignment=assignment+CASE WHEN owner_id<>$4 OR helper_id IS DISTINCT FROM NULLIF($5,'')::bigint THEN 1 ELSE 0 END,
   deadline_version=deadline_version+CASE WHEN due<>$6 OR owner_id<>$4 OR helper_id IS DISTINCT FROM NULLIF($5,'')::bigint THEN 1 ELSE 0 END,
   overdue_recorded=overdue_recorded AND due=$6 AND owner_id=$4 AND helper_id IS NOT DISTINCT FROM NULLIF($5,'')::bigint
   WHERE center=$1 AND id=$9 RETURNING id`, append(args, p.ID)...).Scan(&id)
	}
	if err != nil {
		return "", err
	}
	return id, err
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
    AND ((pre.id=t.prerequisite_id AND t.status<>'todo') OR (pre.parent_id=t.id AND t.status='done'))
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

func (s Store) Overdue(ctx context.Context) error {
	_, err := s.DB.ExecContext(ctx, `WITH due AS (
  SELECT t.center,t.id FROM center_tasks t JOIN centers c ON c.slug=t.center
  WHERE NOT overdue_recorded AND status<>'done' AND due<(now() AT TIME ZONE c.timezone)::date
  ORDER BY due LIMIT 50 FOR UPDATE OF t SKIP LOCKED
 ), updated AS (
  UPDATE center_tasks t SET overdue_recorded=true FROM due WHERE t.center=due.center AND t.id=due.id RETURNING t AS task
 ) SELECT capture_task_message(task,'task.overdue') FROM updated`)
	return err
}
