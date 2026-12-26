package tuition

import (
	"arezo/internal/access"
	"context"
	"encoding/json"
	"errors"
)

func (s Store) Read(ctx context.Context, h []byte, c, id string) (json.RawMessage, error) {
	if id != "" && !uuid.MatchString(id) {
		return nil, Invalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	actor, err := access.Require(ctx, tx, h, c, "finance.view")
	staff := err == nil
	if errors.Is(err, access.Denied) {
		actor, err = access.Require(ctx, tx, h, c, "tuition.mine")
	}
	if err != nil {
		return nil, err
	}
	var raw json.RawMessage
	err = tx.QueryRowContext(ctx, `
 WITH visible AS (
  SELECT e.id,a.display_name AS student,coalesce(ac.title,y.title) AS school_year,
    CASE WHEN ac.id IS NULL THEN t.title ELSE 'دورهٔ ماهور' END AS track,e.deleted_at IS NOT NULL AS archived,
    (now() AT TIME ZONE c.timezone)::date AS today, c.title AS center_title,
    coalesce(d.amount,0) AS gross,coalesce(d.discount,0) AS discount,
    coalesce((SELECT max(revision) FROM tuition_documents WHERE center=e.center AND enrollment_id=e.id),0) AS revision
  FROM student_enrollments e JOIN centers c ON c.slug=e.center JOIN accounts a ON a.id=e.account_id
  JOIN education_years y ON y.center=e.center AND y.id=e.year_id JOIN education_catalog t ON t.center=e.center AND t.id=e.track_id
  LEFT JOIN academy_courses ac ON ac.center=e.center AND ac.year_id=e.year_id
  LEFT JOIN tuition_documents d ON d.center=e.center AND d.enrollment_id=e.id AND d.revision=1
  WHERE e.center=$1 AND ($2::boolean OR (e.account_id=$3 AND d.number IS NOT NULL))
    AND (e.deleted_at IS NULL OR d.number IS NOT NULL) AND ($4='' OR e.id=NULLIF($4,'')::uuid)
 ), balances AS (
   SELECT b.*,v.today FROM tuition_balances b JOIN visible v ON v.id=b.enrollment_id WHERE b.center=$1
 )
 SELECT jsonb_build_object('staff',$2,'today',(now() AT TIME ZONE c.timezone)::date,'center',c.title,
  'items',COALESCE((SELECT jsonb_agg(jsonb_build_object(
   'id',v.id,'student',v.student,'year',v.school_year,'track',v.track,'archived',v.archived,
   'gross',v.gross,'discount',v.discount,'revision',v.revision,
   'paid',coalesce(totals.paid,0),'remaining',coalesce(totals.remaining,0),
   'overdue',coalesce(totals.overdue,0),'nextDue',coalesce(totals.next_due::text,''),
   'installments',CASE WHEN $4='' THEN '[]'::jsonb ELSE coalesce(totals.parts,'[]') END,
   'documents',CASE WHEN $4='' THEN '[]'::jsonb ELSE coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'number',d.number::text,'action',d.action,'amount',d.amount,'createdAt',d.created_at,'method',d.method,
        'original',coalesce(d.original::text,''),'reference',CASE WHEN $2 THEN d.reference ELSE '' END,
        'actor',CASE WHEN $2 THEN op.display_name ELSE '' END,'reason',CASE WHEN $2 THEN d.reason ELSE '' END,
        'allocations',coalesce((SELECT jsonb_agg(jsonb_build_object('position',x.position,'amount',x.amount) ORDER BY x.position)
         FROM tuition_allocations x WHERE x.center=d.center AND x.enrollment_id=d.enrollment_id AND x.number=d.number),'[]')
       ) ORDER BY d.revision DESC)
      FROM tuition_documents d JOIN accounts op ON op.id=d.actor_id WHERE d.center=$1 AND d.enrollment_id=v.id
   ),'[]') END
  ) ORDER BY v.student,v.school_year DESC,v.id) FROM visible v LEFT JOIN (
    SELECT enrollment_id,sum(paid) paid,sum(remaining) remaining,sum(remaining) FILTER(WHERE due<today) overdue,
           min(due) FILTER(WHERE remaining>0 AND due>=today) next_due,
           jsonb_agg(jsonb_build_object('position',position,'amount',amount,'paid',paid,'remaining',remaining,'due',due) ORDER BY position) parts
    FROM balances GROUP BY enrollment_id
  ) totals ON totals.enrollment_id=v.id),'[]')) FROM centers c WHERE c.slug=$1`, c, staff, actor.ID, id).Scan(&raw)
	return raw, err
}
