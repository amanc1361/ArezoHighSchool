UPDATE permissions SET implemented=true WHERE code IN ('finance.view','tuition.manage','payments.record','payments.correct');
INSERT INTO permissions(code,title,category,scope,implemented)
VALUES ('tuition.mine','مشاهدهٔ صورتحساب خود','مالی','assigned',true);
INSERT INTO role_permissions(role,permission) VALUES ('student','tuition.mine');

CREATE TABLE tuition_documents (
  center text NOT NULL,
  enrollment_id uuid NOT NULL,
  number bigint GENERATED ALWAYS AS IDENTITY,
  revision integer NOT NULL CHECK(revision>0),
  action text NOT NULL CHECK(action IN ('issue','pay','reverse')),
  amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 9000000000000000 AND amount%10=0),
  discount bigint NOT NULL DEFAULT 0 CHECK(discount>=0 AND discount<amount AND discount%10=0),
  method text NOT NULL DEFAULT '',
  reference text NOT NULL DEFAULT '',
  original bigint,
  reason text NOT NULL DEFAULT '',
  actor_id bigint NOT NULL REFERENCES accounts,
  request_id uuid NOT NULL,
  fingerprint bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(center,enrollment_id,number),
  UNIQUE(center,enrollment_id,revision),
  UNIQUE(center,actor_id,request_id),
  UNIQUE(center,enrollment_id,original),
  FOREIGN KEY(center,enrollment_id) REFERENCES student_enrollments(center,id),
  FOREIGN KEY(center,enrollment_id,original) REFERENCES tuition_documents(center,enrollment_id,number),
  CHECK((action='issue')=(revision=1)),
  CHECK((action='reverse')=(original IS NOT NULL)),
  CHECK(action='issue' OR discount=0)
);
CREATE TABLE tuition_installments (
  center text NOT NULL, enrollment_id uuid NOT NULL,
  position integer NOT NULL CHECK(position BETWEEN 1 AND 36),
  due date NOT NULL, amount bigint NOT NULL CHECK(amount>0 AND amount%10=0),
  PRIMARY KEY(center,enrollment_id,position),
  UNIQUE(center,enrollment_id,due),
  FOREIGN KEY(center,enrollment_id) REFERENCES student_enrollments(center,id)
);
CREATE TABLE tuition_allocations (
  center text NOT NULL, enrollment_id uuid NOT NULL, number bigint NOT NULL,
  position integer NOT NULL, amount bigint NOT NULL CHECK(amount<>0 AND amount%10=0),
  PRIMARY KEY(center,enrollment_id,number,position),
  FOREIGN KEY(center,enrollment_id,number) REFERENCES tuition_documents(center,enrollment_id,number),
  FOREIGN KEY(center,enrollment_id,position) REFERENCES tuition_installments(center,enrollment_id,position)
);
CREATE INDEX tuition_allocated ON tuition_allocations(center,enrollment_id,position);
CREATE TRIGGER immutable_documents BEFORE UPDATE OR DELETE ON tuition_documents FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE TRIGGER immutable_installments BEFORE UPDATE OR DELETE ON tuition_installments FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE TRIGGER immutable_allocations BEFORE UPDATE OR DELETE ON tuition_allocations FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();

CREATE VIEW tuition_balances AS
 SELECT i.center,i.enrollment_id,i.position,i.due,i.amount,
        coalesce(sum(a.amount),0)::bigint AS paid,
        i.amount-coalesce(sum(a.amount),0)::bigint AS remaining
 FROM tuition_installments i LEFT JOIN tuition_allocations a USING(center,enrollment_id,position)
 GROUP BY i.center,i.enrollment_id,i.position;

ALTER TABLE notification_catalog DROP CONSTRAINT notification_catalog_scope_check;
ALTER TABLE notification_catalog ADD CHECK(scope IN ('attendance','learning','classes','enrollment','exam','task','tuition'));
INSERT INTO notification_catalog VALUES
 ('tuition.issued','صدور صورتحساب شهریه','شهریه','tuition'),
 ('tuition.paid','ثبت پرداخت شهریه','شهریه','tuition'),
 ('tuition.reversed','اصلاح دریافت شهریه','شهریه','tuition');

ALTER FUNCTION notification_recipient_allowed(uuid,bigint,text,bigint) RENAME TO nonfinancial_recipient_allowed;
CREATE FUNCTION notification_recipient_allowed(ev uuid,who bigint,aud text,subject bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT nonfinancial_recipient_allowed(ev,who,aud,subject) AND
 CASE WHEN e.kind LIKE 'tuition.%' THEN aud='student' AND EXISTS(
  SELECT FROM student_enrollments se JOIN effective_permissions p ON p.center=se.center AND p.account_id=se.account_id
  WHERE se.center=e.center AND se.id=e.entity_id AND se.account_id=who AND p.code='tuition.mine'
 ) ELSE true END FROM notification_events e WHERE e.id=ev
$$;

-- Check final totals after the document and all its allocation rows have been inserted.
CREATE FUNCTION check_tuition_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry tuition_documents%ROWTYPE;
  allocated numeric;
BEGIN
  IF TG_TABLE_NAME='tuition_installments' THEN
    SELECT * INTO STRICT entry FROM tuition_documents
      WHERE center=NEW.center AND enrollment_id=NEW.enrollment_id AND revision=1;
  ELSE
    SELECT * INTO STRICT entry FROM tuition_documents
      WHERE center=NEW.center AND enrollment_id=NEW.enrollment_id AND number=NEW.number;
  END IF;
  SELECT coalesce(sum(amount),0) INTO allocated FROM tuition_allocations
    WHERE center=entry.center AND enrollment_id=entry.enrollment_id AND number=entry.number;
  IF allocated <> (CASE entry.action WHEN 'issue' THEN 0 WHEN 'pay' THEN entry.amount ELSE -entry.amount END)
    OR (entry.action='issue' AND entry.amount-entry.discount<>(SELECT coalesce(sum(amount),0)
      FROM tuition_installments WHERE center=entry.center AND enrollment_id=entry.enrollment_id))
    OR EXISTS(SELECT FROM tuition_balances WHERE center=entry.center AND enrollment_id=entry.enrollment_id
      AND (paid<0 OR remaining<0)) THEN
    RAISE EXCEPTION 'Invalid tuition balance' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER tuition_totals AFTER INSERT ON tuition_documents
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_tuition_balance();
CREATE CONSTRAINT TRIGGER installment_totals AFTER INSERT ON tuition_installments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_tuition_balance();
CREATE CONSTRAINT TRIGGER allocation_totals AFTER INSERT ON tuition_allocations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_tuition_balance();
