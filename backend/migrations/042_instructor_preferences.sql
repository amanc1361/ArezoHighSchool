-- Soft annual preferences deliberately do not participate in published-resource guards.
CREATE FUNCTION valid_instructor_preferences(v jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE r jsonb;
BEGIN
 IF jsonb_typeof(v) <> 'array' OR jsonb_array_length(v)>70 THEN RETURN false; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(v) LOOP
  IF jsonb_typeof(r)<>'object' OR NOT (r ?& ARRAY['day','start','end']) THEN RETURN false; END IF;
  IF jsonb_typeof(r->'day')<>'number' OR jsonb_typeof(r->'start')<>'number' OR jsonb_typeof(r->'end')<>'number' THEN RETURN false; END IF;
  IF (r->>'day')::numeric <> trunc((r->>'day')::numeric) OR (r->>'start')::numeric <> trunc((r->>'start')::numeric) OR (r->>'end')::numeric <> trunc((r->>'end')::numeric) THEN RETURN false; END IF;
  IF (r->>'day')::int NOT BETWEEN 0 AND 6 OR (r->>'start')::int<0 OR (r->>'end')::int>1440 OR (r->>'end')::int<=(r->>'start')::int THEN RETURN false; END IF;
 END LOOP;
 RETURN NOT EXISTS(SELECT FROM jsonb_array_elements(v) WITH ORDINALITY a(r,n),jsonb_array_elements(v) WITH ORDINALITY b(r,n) WHERE a.n<b.n AND a.r->>'day'=b.r->>'day' AND (a.r->>'start')::int<(b.r->>'end')::int AND (b.r->>'start')::int<(a.r->>'end')::int);
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
CREATE TABLE education_instructor_preferences (
 center text NOT NULL,
 instructor_id uuid NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 ranges jsonb NOT NULL DEFAULT '[]' CHECK(valid_instructor_preferences(ranges)),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,instructor_id),
 FOREIGN KEY(center,instructor_id) REFERENCES education_instructors(center,id)
);
