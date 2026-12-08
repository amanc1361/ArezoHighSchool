BEGIN;
LOCK TABLE attendance_events IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE demo_event_repair ON COMMIT DROP AS
SELECT e.id,
coalesce((SELECT jsonb_agg(jsonb_build_object('name',m.student_name,'before',jsonb_build_object('accountId',m.account_id,'status','unmarked','lateMinutes',0,'note',''),'after',jsonb_build_object('accountId',m.account_id,'status',m.status,'lateMinutes',m.late_minutes,'note',m.note)) ORDER BY m.account_id) FROM attendance_marks m WHERE m.center=e.center AND m.session_id=e.session_id),'[]'::jsonb) AS changes
FROM attendance_events e
WHERE e.center='school' AND e.reason='دادهٔ نمایشی برای بازبینی دفتر حضور'
AND e.changes->>'demo'='true' AND jsonb_typeof(e.changes)='object'
AND e.session_id::text IN (SELECT s->>'id' FROM demo_scenarios d CROSS JOIN LATERAL jsonb_array_elements(d.manifest->'sessions') s WHERE d.name='coherent-school-v1');
ALTER TABLE attendance_events DISABLE TRIGGER immutable_history;
UPDATE attendance_events e SET changes=r.changes FROM demo_event_repair r WHERE e.id=r.id;
ALTER TABLE attendance_events ENABLE TRIGGER immutable_history;
COMMIT;
