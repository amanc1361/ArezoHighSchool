-- Negaresh Payamak (payamak-panel) provider + admin-managed SMS templates.
ALTER TABLE sms_settings ADD COLUMN IF NOT EXISTS username text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS sms_templates(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  body_id bigint NOT NULL CHECK(body_id>0),
  body text NOT NULL DEFAULT '',
  variables jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS sms_templates_body_id_idx ON sms_templates(body_id);

-- One mapping per outgoing SMS kind: 'otp' plus every notification_catalog kind.
-- variable_sources is an ordered jsonb array; each entry is a source key
-- (code/event/center/date/recipient/subject/title/body) or 'fixed:<text>'.
CREATE TABLE IF NOT EXISTS sms_template_mappings(
  event_kind text PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES sms_templates(id) ON DELETE CASCADE,
  variable_sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
