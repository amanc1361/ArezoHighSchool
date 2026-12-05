CREATE TABLE mobile_invitations(mobile text PRIMARY KEY,center text REFERENCES centers NOT NULL,
 username text UNIQUE NOT NULL,display_name text NOT NULL,password_hash text NOT NULL,
 issued_by text NOT NULL,expires timestamptz NOT NULL DEFAULT now()+interval '7 days');
