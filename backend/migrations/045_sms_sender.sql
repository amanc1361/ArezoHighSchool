-- The gateway owner controls the shared line. Center-specific rules cannot
-- promote a previously entered number into a system-wide setting.
ALTER TABLE sms_settings ADD COLUMN sender text NOT NULL DEFAULT ''
    CHECK (sender ~ '^[0-9]{0,20}$');
