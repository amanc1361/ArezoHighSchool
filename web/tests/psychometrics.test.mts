import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Page, type APIResponse } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";

test("common-cohort psychometrics: sufficient, missing, constant, negative and key versions",{timeout:240000},async()=>{
 assert.equal(process.env.AREZO_ANALYSIS_TEST_WRITES,"isolated");const db=new URL(process.env.DATABASE_URL!);assert.equal(db.hostname,"127.0.0.1");assert.equal(db.port,"15439");assert.match(db.pathname,/^\/arezo_analysis_phase4_(psych|groups)_20261211$/);
 const baseURL=process.env.AREZO_TEST_WEB_URL!;assert.equal(new URL(baseURL).port,"3117");
 const context=await chromium.launchPersistentContext(fileURLToPath(new URL("../../.taste-skill/chrome-psych-acceptance",import.meta.url)),{executablePath:process.env.CHROME_BIN,headless:true,args:["--no-sandbox"],baseURL,viewport:{width:1440,height:1000}});
 const page=context.pages()[0],learner=await context.browser()!.newPage({baseURL});const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 async function json(r:APIResponse){assert.equal(r.status(),200,await r.text());return r.json()}
 async function login(p:Page,user:string){await p.goto("/login/school");await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);await p.getByLabel("رمز عبور",{exact:true}).fill("Arezo-demo-1405");await p.getByRole("button",{name:"ورود",exact:true}).click();await p.waitForURL("**/workspace/school")}
 function local(offset:number){const ps=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(Date.now()+offset));const v=(k:string)=>ps.find(p=>p.type===k)?.value;return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`}
 const out=fileURLToPath(new URL("../../.impeccable/review/",import.meta.url));await fs.mkdir(out,{recursive:true});
 async function capture(state:string,open=false){
  if(open){const detail=page.locator(".analysis-statistic-method");if(!await detail.getAttribute("open"))await detail.locator("summary").click()}
  for(const [width,label] of [[1440,"desktop"],[1024,"tablet"],[390,"mobile"],[320,"small"]] as const){await page.setViewportSize({width,height:1000});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();scrollTo(0,0)});await page.waitForTimeout(200);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--action").trim()),"#712272");await page.screenshot({path:out+`psych-${state}-${label}.png`,fullPage:true})}
 }
 try{
 await login(page,"manager");await login(learner,"sara");const refs=await educationReferences(page.request),root="/api/centers/school",title="پذیرش همسانی درونی "+randomUUID().slice(0,8),questions:any[]=[];
 for(const [n,points100] of [100,200,300].entries())questions.push(await json(await page.request.post(root+"/questions",{data:{requestId:randomUUID(),expectedVersion:0,content:{kind:"single_choice",formatVersion:1,body:{options:[{id:"a",text:"گزینهٔ اول"},{id:"b",text:"گزینهٔ دوم"}],fixedOrder:false},prompt:["درک مبانی اثر","تحلیل روش اجرا","جمع‌بندی و تفسیر اثر با توجه به شواهد و استدلال‌های ارائه‌شده"][n],choices:[],imageId:"",alt:"",courseId:refs.course.id,topicId:refs.topic.id,subject:"",topic:"",skill:title,source:"پذیرش مستقل",difficulty:"medium",points100,fixedOptions:false},structuredKey:{correct:["a"]}}})));
 const examContent={title,instructions:"همسانی درونی مستقل",opensLocal:local(-3600000),closesLocal:local(7200000),minutes:30,groups:[],users:["sara"],questions:questions.map(q=>({id:q.id,version:1})),rules:{attempts:1,shuffleQuestions:false,shuffleOptions:false,backtracking:true,resultMode:"manual",resultLocal:"",exceptions:[]}};
 async function newExam(name:string,penalty=false){const e=await json(await page.request.post(root+"/exams",{data:{requestId:randomUUID(),expectedRevision:0,content:{...examContent,title:name,...(penalty?{marking:{version:1,method:"penalty",wrong100:-150,blank100:0}}:{})}}}));await json(await page.request.post(`${root}/exams/${e.id}/publish`,{data:{revision:e.revision}}));return e}
 const draft=await newExam(title);let attempt=await json(await learner.request.post(`${root}/participation/${draft.id}/start`,{data:{requestId:randomUUID()}}));
 for(let n=0;n<3;n++)attempt=await json(await learner.request.put(`${root}/attempts/${attempt.id}`,{data:{requestId:randomUUID(),expectedRevision:attempt.revision,questionId:questions[n].id,answer:{selected:["a"]},nextPosition:Math.min(n+1,2)}}));
 await json(await learner.request.post(`${root}/attempts/${attempt.id}/submit`,{data:{revision:attempt.revision}}));
 const queue=await json(await page.request.get(`${root}/marking?exam=${draft.id}`)),sheetID=queue.items[0].id,markAPI=`${root}/marking/${sheetID}`;
 const sheet=await json(await page.request.get(markAPI));await json(await page.request.post(markAPI+"/publish",{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار اولیهٔ پذیرش"}}));
 const api=`${root}/exam-analysis/${draft.id}`,path=`/workspace/school/analysis/${draft.id}`;
 const small=await json(await page.request.get(api));assert.equal(small.reliability.sample,1);assert.equal(small.reliability.status,"insufficient_sample");assert.equal(small.reliability.alpha,null);
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();await capture("insufficient");
 // A real API submission/release above anchors these bounded storage fixtures.
 // They exercise coefficients and exclusion rules, not 30 independent clients.
 function cohort(exam:string,mode:"variable"|"constant"|"negative",count:number,extras=false){
  for(const id of [exam,attempt.id,sheetID])assert.match(id,/^[a-f0-9-]{36}$/);
  execFileSync("docker",["exec","-i","arezo-builder-acceptance-db","psql","-U","postgres","-d",db.pathname.slice(1),"-v","ON_ERROR_STOP=1"],{input:`DO $$ DECLARE aid bigint; attempt_uuid uuid; sheet_uuid uuid; bit integer; score_rows jsonb; score_total integer; snapshots jsonb; fixture_answers jsonb; BEGIN FOR n IN 1..${count} LOOP
   bit:=CASE WHEN '${mode}'='constant' OR n%2=1 THEN 1 ELSE 0 END;
   INSERT INTO accounts(username,display_name,password_hash) VALUES('psych-fixture-'||gen_random_uuid(),'دادهٔ ساختگی پذیرش','unused') RETURNING id INTO aid;
   SELECT questions,answers INTO snapshots,fixture_answers FROM exam_attempts WHERE center='school' AND id='${attempt.id}';
   IF '${mode}'='negative' AND bit=1 THEN fixture_answers:=jsonb_set(fixture_answers,ARRAY['${questions[2].id}'],'{"selected":["b"]}'::jsonb); END IF;
   IF bit=0 THEN IF '${mode}'='negative' THEN fixture_answers:='{}'::jsonb; ELSE SELECT jsonb_object_agg(key,'{"selected":["b"]}'::jsonb) INTO fixture_answers FROM jsonb_each(fixture_answers); END IF; END IF;
   ${extras?"IF n=32 THEN snapshots:=jsonb_set(snapshots,'{2,version}','2'); END IF;":""}
   INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest)
   SELECT center,'${exam}'::uuid,aid,1,gen_random_uuid(),snapshots,fixture_answers,due_at,clock_timestamp(),gen_random_uuid(),'manual','isolated-fixture' FROM exam_attempts WHERE center='school' AND id='${attempt.id}' RETURNING id INTO attempt_uuid;
   SELECT id INTO sheet_uuid FROM marking_sheets WHERE center='school' AND attempt_id=attempt_uuid;
   INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version) SELECT center,attempt_uuid,question_id,question_version FROM exam_question_presentations WHERE center='school' AND attempt_id='${attempt.id}' ${extras?"AND (n!=31 OR question_id!='"+questions[0].id+"'::uuid)":""};
   ${extras?"IF n!=30 THEN":""}
   SELECT jsonb_agg(jsonb_set(item,'{score100}',to_jsonb(CASE WHEN '${mode}'='negative' AND item->>'questionId'='${questions[2].id}' THEN -150*bit ELSE (item->>'points100')::int*bit END))) INTO score_rows FROM marking_releases r,jsonb_array_elements(r.payload->'rows') item WHERE r.center='school' AND r.sheet_id='${sheetID}' AND r.version=1;
   SELECT sum((item->>'score100')::int) INTO score_total FROM jsonb_array_elements(score_rows) item;
   INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,sheet_uuid,1,1,jsonb_set(jsonb_set(payload,'{rows}',score_rows),'{score100}',to_jsonb(score_total)) FROM marking_releases WHERE center='school' AND sheet_id='${sheetID}' AND version=1;
   ${extras?"END IF;":""}
  END LOOP; END $$;`,encoding:"utf8",stdio:["pipe","pipe","pipe"]});
 }
 cohort(draft.id,"variable",32,true);
 const enough=await json(await page.request.get(api));assert.equal(enough.submitted,33);assert.equal(enough.reliability.sample,30);assert.equal(enough.reliability.excluded,3);assert.equal(enough.reliability.noReport,1);assert.equal(enough.reliability.unobserved,1);assert.equal(enough.reliability.incompatible,1);assert.ok(Math.abs(enough.reliability.alpha-11/12)<1e-10);for(const q of enough.questions)assert.ok(Math.abs(q.discrimination.correlation-1)<1e-10);
 for(const secret of ["accountId","attemptId","PRIVATE","structuredKey","feedback"])assert.ok(!JSON.stringify(enough).includes(secret));
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();await capture("sufficient",true);await page.locator(".analysis-statistic-method summary").press("Enter");assert.equal(await page.locator(".analysis-statistic-method").getAttribute("open"),null);
 const constant=await newExam(title+" ثابت");cohort(constant.id,"constant",30);
 const constantData=await json(await page.request.get(`${root}/exam-analysis/${constant.id}`));assert.equal(constantData.reliability.sample,30);assert.equal(constantData.reliability.status,"constant_total");assert.equal(constantData.reliability.alpha,null);assert.equal(constantData.questions[0].discrimination.status,"constant_item");
 await page.goto(`/workspace/school/analysis/${constant.id}`);await page.getByRole("heading",{name:title+" ثابت",exact:true}).waitFor();await capture("constant");
 const negative=await newExam(title+" منفی",true);cohort(negative.id,"negative",30);
 const negativeData=await json(await page.request.get(`${root}/exam-analysis/${negative.id}`));assert.ok(Math.abs(negativeData.reliability.alpha+10/3)<1e-10);assert.ok(Math.abs(negativeData.questions[2].discrimination.correlation+1)<1e-10);
 await page.goto(`/workspace/school/analysis/${negative.id}`);await page.getByRole("heading",{name:title+" منفی",exact:true}).waitFor();await page.getByText("آلفا منفی است",{exact:false}).waitFor();await capture("negative");
 const preview=await json(await page.request.post(`${root}/regrading/${draft.id}/preview`,{data:{requestId:randomUUID(),expectedKeyVersion:0,changes:[{questionId:questions[0].id,key:{correct:["b"]}}],reason:"پذیرش تفکیک همسانی درونی با کلید"}}));await json(await page.request.post(`${root}/regrading/batches/${preview.id}/apply`,{data:{confirmed:true}}));
 const revised=await json(await page.request.get(markAPI));await json(await page.request.post(markAPI+"/publish",{data:{requestId:randomUUID(),expectedRevision:revised.revision,reason:"انتشار مستقل کلید جدید"}}));
 const current=await json(await page.request.get(api)),historical=await json(await page.request.get(api+"?keyVersion=0"));assert.equal(current.reliability.sample,1);assert.equal(current.reliability.alpha,null);assert.ok(Math.abs(historical.reliability.alpha-11/12)<1e-10);
 assert.equal((await learner.request.get(api)).status(),403);await fs.writeFile("/tmp/arezo-psych-result.json",JSON.stringify({exam:draft.id,title,enough,current,negative:negativeData.reliability},null,2));assert.deepEqual(errors,[]);
 }finally{await context.close()}
});
