\set ON_ERROR_STOP on
BEGIN;
-- Disposable acceptance databases only; never use the application's main DB.
DO $$ BEGIN
 IF current_database() NOT LIKE 'arezo_selection_%' AND current_database() NOT LIKE 'arezo_ranking_%' THEN
  RAISE EXCEPTION 'ranking fixture requires an isolated acceptance database';
 END IF;
END $$;
CREATE TEMP TABLE rank_fixture_ids(state text, id uuid);
DO $$
DECLARE
 actor bigint;
 q uuid := gen_random_uuid();
 qcontent jsonb;
 exam uuid;
 learner bigint;
 attempt uuid;
 sheet uuid;
 state text;
 n int;
 total int;
 score int;
 batch uuid;
BEGIN
 SELECT id INTO STRICT actor FROM accounts WHERE username='manager';
 qcontent:=jsonb_build_object('id',q,'version',1,'kind','single_choice','formatVersion',1,'prompt','سؤال ساختگی پذیرش رتبهٔ مشترک','points100',200,'choices',jsonb_build_array('اول','دوم'),'body',jsonb_build_object('options',jsonb_build_array(jsonb_build_object('id','a','text','اول'),jsonb_build_object('id','b','text','دوم')),'fixedOrder',false));
 INSERT INTO questions(center,id,author_id,current_version) VALUES('school',q,actor,1);
 INSERT INTO question_versions(center,question_id,version,content,answer_key,structured_key,actor_id,request_id,fingerprint) VALUES('school',q,1,qcontent,0,'{"correct":["a"]}',actor,gen_random_uuid(),'ranking-isolated-fixture');
 FOREACH state IN ARRAY ARRAY['empty','small','complete','pending','pagination'] LOOP
  exam:=gen_random_uuid();
  INSERT INTO rank_fixture_ids VALUES(state,exam);
  INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES('school',exam,actor,jsonb_build_object('title','پذیرش رتبه‌های مشترک · '||state,'rules',jsonb_build_object('resultMode','manual','resultSelection','best')),'{}',now(),now()-interval '1 hour',now()+interval '1 hour','Asia/Tehran');
  INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key,structured_key) VALUES('school',exam,0,q,1,qcontent,0,'{"correct":["a"]}');
  total:=CASE state WHEN 'empty' THEN 0 WHEN 'small' THEN 9 WHEN 'pagination' THEN 35 WHEN 'pending' THEN 13 ELSE 12 END;
  FOR n IN 1..total LOOP
   INSERT INTO accounts(username,display_name,password_hash) VALUES('ranking.demo.'||gen_random_uuid(),'هنرجوی ساختگی رتبه '||n,'unused-test-fixture') RETURNING id INTO learner;
   INSERT INTO memberships(account_id,center,role) VALUES(learner,'school','student');
   attempt:=gen_random_uuid();
   INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES('school',attempt,exam,learner,1,gen_random_uuid(),jsonb_build_array(qcontent),now()+interval '1 hour',now(),gen_random_uuid(),'manual','isolated-ranking');
   SELECT id INTO STRICT sheet FROM marking_sheets WHERE center='school' AND attempt_id=attempt;
   IF state='pending' AND n=13 THEN CONTINUE; END IF;
   score:=CASE WHEN state='pagination' THEN n*7 ELSE (ARRAY[220,200,200,150,100,100,50,0,-20,-20,150,0])[n] END;
   INSERT INTO marking_releases(center,sheet_id,version,revision,payload) VALUES('school',sheet,1,1,jsonb_build_object('keyVersion',0,'score100',score,'points100',200,'pending',0,'rows',jsonb_build_array(jsonb_build_object('questionId',q,'score100',score,'points100',200))));
  END LOOP;
  IF state='pending' THEN
   batch:=gen_random_uuid();
   INSERT INTO marking_regrade_batches(center,id,exam_id,actor_id,request_id,base_version,fingerprint,roster_hash,reason,changes,preview,expires_at) VALUES('school',batch,exam,actor,gen_random_uuid(),0,'test','test','پذیرش مستقل تغییر کلید','[]','{}',now()+interval '1 hour');
   INSERT INTO marking_key_versions(center,exam_id,version,batch_id,overrides) VALUES('school',exam,1,batch,'{}');
  END IF;
 END LOOP;
END $$;
SELECT json_object_agg(state,id)::text FROM rank_fixture_ids;
COMMIT;
