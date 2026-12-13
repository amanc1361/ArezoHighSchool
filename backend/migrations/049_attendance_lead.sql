ALTER TABLE attendance_registers ADD COLUMN lead_id uuid,
 ADD FOREIGN KEY(center,session_id,lead_id)
 REFERENCES calendar_published_instructors(center,session_id,instructor_id);
ALTER TABLE attendance_events DROP CONSTRAINT attendance_events_action_check;
ALTER TABLE attendance_events ADD CHECK(action IN ('save','finalize','reopen','assign'));

-- Preserve previous events and marks. Continue with the most recent assigned instructor who wrote the register.
UPDATE attendance_registers r SET lead_id=(
 SELECT i.instructor_id FROM attendance_events e
 JOIN calendar_published_instructors i ON i.center=e.center AND i.session_id=e.session_id AND i.account_id=e.actor_id
 WHERE e.center=r.center AND e.session_id=r.session_id AND e.action IN ('save','finalize')
 ORDER BY e.id DESC LIMIT 1
);
