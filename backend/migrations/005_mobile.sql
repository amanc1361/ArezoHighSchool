ALTER TABLE accounts ADD COLUMN mobile text UNIQUE CHECK(mobile ~ '^09[0-9]{9}$');
CREATE TABLE sms_settings(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),provider text NOT NULL DEFAULT 'off',template text NOT NULL DEFAULT '',secret bytea,revision bigint NOT NULL DEFAULT 1,updated_by text NOT NULL DEFAULT '',updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO sms_settings(singleton) VALUES(true);
CREATE TABLE otp_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),mobile text NOT NULL,center text REFERENCES centers NOT NULL,purpose text NOT NULL,account_id bigint REFERENCES accounts,code_hash bytea NOT NULL,attempts integer NOT NULL DEFAULT 0,issued timestamptz NOT NULL DEFAULT now(),expires timestamptz NOT NULL,used boolean NOT NULL DEFAULT false);
CREATE INDEX otp_phone_time ON otp_requests(mobile,issued);
CREATE TABLE sms_queue(request_id uuid PRIMARY KEY REFERENCES otp_requests ON DELETE CASCADE,payload bytea,state text NOT NULL DEFAULT 'pending',tries integer NOT NULL DEFAULT 0,due timestamptz NOT NULL DEFAULT now(),provider text NOT NULL,settings_revision bigint NOT NULL);
CREATE INDEX sms_pending ON sms_queue(due) WHERE state='pending';
