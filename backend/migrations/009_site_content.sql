CREATE TABLE site_content(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),revision bigint NOT NULL DEFAULT 1,draft jsonb NOT NULL,published jsonb NOT NULL);
CREATE TABLE site_content_history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,revision bigint NOT NULL,actor text NOT NULL,action text NOT NULL,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
UPDATE permissions SET implemented=true WHERE code IN ('site.edit','site.publish');
CREATE TABLE site_media(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),mime text NOT NULL,data bytea NOT NULL,actor text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
