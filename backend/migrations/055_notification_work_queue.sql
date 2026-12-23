-- Terminal delivery history must not make idle worker polls more expensive.
CREATE INDEX notification_unexpanded ON notification_events(created_at,id)
 WHERE NOT expanded;
CREATE INDEX notification_work_queue ON notification_deliveries(state,due_at)
 WHERE state IN ('pending','awaiting_approval','sending');
