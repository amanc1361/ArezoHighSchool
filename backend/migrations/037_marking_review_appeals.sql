CREATE TABLE marking_reviews (
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),sheet_id uuid NOT NULL,question_id uuid NOT NULL,
 state text NOT NULL DEFAULT 'requested' CHECK(state IN('requested','conflict','confirmed','resolved')),
 requester_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,primary_actors bigint[] NOT NULL,
 primary_mark jsonb NOT NULL,secondary_mark jsonb,reviewer_id bigint REFERENCES accounts,resolver_id bigint REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(center,id),FOREIGN KEY(center,sheet_id) REFERENCES marking_sheets,
 UNIQUE(center,sheet_id,requester_id,request_id),
 CHECK((state='requested' AND reviewer_id IS NULL AND secondary_mark IS NULL) OR
       (state<>'requested' AND reviewer_id IS NOT NULL AND secondary_mark IS NOT NULL)),
 CHECK((state='resolved')=(resolver_id IS NOT NULL))
);
CREATE UNIQUE INDEX marking_one_review_open ON marking_reviews(center,sheet_id) WHERE state IN('requested','conflict');
CREATE TABLE marking_appeals (
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),sheet_id uuid NOT NULL,question_id uuid NOT NULL,
 version integer NOT NULL,request_id uuid NOT NULL,creator_id bigint NOT NULL REFERENCES accounts,
 text text NOT NULL,state text NOT NULL DEFAULT 'open' CHECK(state IN('open','closed')),
 revision integer NOT NULL DEFAULT 1,reply text NOT NULL DEFAULT '',decision text NOT NULL DEFAULT '',
 decider_id bigint REFERENCES accounts,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),decided_at timestamptz,
 PRIMARY KEY(center,id),FOREIGN KEY(center,sheet_id,version) REFERENCES marking_releases(center,sheet_id,version),
 UNIQUE(center,sheet_id,version,question_id),UNIQUE(center,sheet_id,creator_id,request_id),
 CHECK((state='open' AND decided_at IS NULL AND decider_id IS NULL AND decision='') OR
       (state='closed' AND decided_at IS NOT NULL AND decider_id IS NOT NULL AND decision IN('keep','revise')))
);
CREATE INDEX marking_appeals_open ON marking_appeals(center,sheet_id) WHERE state='open';
CREATE FUNCTION marking_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'review history is retained' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='marking_reviews' THEN
  IF OLD.state IN('confirmed','resolved') OR NEW.primary_mark<>OLD.primary_mark OR NEW.primary_actors<>OLD.primary_actors OR NEW.sheet_id<>OLD.sheet_id OR NEW.question_id<>OLD.question_id OR NEW.requester_id<>OLD.requester_id OR NEW.request_id<>OLD.request_id OR NEW.center<>OLD.center OR NEW.id<>OLD.id THEN
   RAISE EXCEPTION 'frozen review cannot change' USING ERRCODE='23514';
  END IF;
 ELSE
  IF OLD.state='closed' OR NEW.text<>OLD.text OR NEW.version<>OLD.version OR NEW.question_id<>OLD.question_id OR NEW.sheet_id<>OLD.sheet_id OR NEW.creator_id<>OLD.creator_id OR NEW.request_id<>OLD.request_id OR NEW.center<>OLD.center OR NEW.id<>OLD.id THEN
   RAISE EXCEPTION 'frozen appeal cannot change' USING ERRCODE='23514';
  END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER review_guard BEFORE UPDATE OR DELETE ON marking_reviews FOR EACH ROW EXECUTE FUNCTION marking_review_guard();
CREATE TRIGGER appeal_guard BEFORE UPDATE OR DELETE ON marking_appeals FOR EACH ROW EXECUTE FUNCTION marking_review_guard();
UPDATE permissions SET implemented=true WHERE code='answers.review';
