-- A line-only change must not invalidate verification codes waiting in the queue.
ALTER TABLE sms_settings ADD COLUMN otp_revision bigint NOT NULL DEFAULT 1;
UPDATE sms_settings SET otp_revision = revision;
