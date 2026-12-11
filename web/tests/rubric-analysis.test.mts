import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Page, type APIResponse } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";

test("released rubric evidence remains private, historical and observation scoped",{timeout:180000},async()=>{
 assert.equal(process.env.AREZO_ANALYSIS_TEST_WRITES,"isolated");const db=new URL(process.env.DATABASE_URL!);assert.equal(db.hostname,"127.0.0.1");assert.equal(db.port,"15439");assert.match(db.pathname,/^\/arezo_analysis_phase4_(rubric|psych|groups)_20261211$/);
 const baseURL=process.env.AREZO_TEST_WEB_URL!;assert.equal(new URL(baseURL).port,"3117");
 const context=await chromium.launchPersistentContext(fileURLToPath(new URL("../../.taste-skill/chrome-rubric-acceptance",import.meta.url)),{executablePath:process.env.CHROME_BIN,headless:true,args:["--no-sandbox"],baseURL,viewport:{width:1440,height:1000}});
 const page=context.pages()[0],learner=await context.browser()!.newPage({baseURL});const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 async function json(r:APIResponse){assert.equal(r.status(),200,await r.text());return r.json()}
 async function login(p:Page,user:string){await p.goto("/login/school");await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);await p.getByLabel("رمز عبور",{exact:true}).fill("Arezo-demo-1405");await p.getByRole("button",{name:"ورود",exact:true}).click();await p.waitForURL("**/workspace/school")}
 function local(offset:number){const ps=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(Date.now()+offset));const v=(k:string)=>ps.find(p=>p.type===k)?.value;return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`}
 const out=fileURLToPath(new URL("../../.impeccable/review/",import.meta.url));await fs.mkdir(out,{recursive:true});
 async function capture(state:string){for(const [width,label] of [[1440,"desktop"],[1024,"tablet"],[390,"mobile"],[320,"small"]] as const){await page.setViewportSize({width,height:1000});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();scrollTo(0,0)});await page.waitForTimeout(200);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--action").trim()),"#712272");await page.screenshot({path:out+`rubric-${state}-${label}.png`,fullPage:true})}}
 try{
 await login(page,"manager");await login(learner,"sara");const refs=await educationReferences(page.request),root="/api/centers/school",title="پذیرش ریزمعیار "+randomUUID().slice(0,8);
 const content={kind:"essay",formatVersion:1,body:{maxCharacters:1000,maxFiles:0},prompt:"تحلیل روش و کیفیت اجرای اثر",choices:[],imageId:"",alt:"",courseId:refs.course.id,topicId:refs.topic.id,subject:"",topic:"",skill:title,source:"پذیرش مستقل",difficulty:"medium",points100:100,fixedOptions:false};
 const key={modelResponse:"PRIVATE MODEL RESPONSE",criteria:[{id:"method",title:"روش حل و استدلال با توضیح کامل مراحل اجرا و تصمیم‌های هنری",points100:40,guide:"PRIVATE METHOD GUIDE"},{id:"quality",title:"کیفیت اجرای اثر",points100:60,guide:"PRIVATE QUALITY GUIDE"}]};
 const question=await json(await page.request.post(root+"/questions",{data:{requestId:randomUUID(),expectedVersion:0,content,structuredKey:key}}));
 const draft=await json(await page.request.post(root+"/exams",{data:{requestId:randomUUID(),expectedRevision:0,content:{title,instructions:"ریزمعیار مستقل",opensLocal:local(-3600000),closesLocal:local(7200000),minutes:30,groups:[],users:["sara"],questions:[{id:question.id,version:1}],rules:{attempts:1,shuffleQuestions:false,shuffleOptions:false,backtracking:true,resultMode:"manual",resultLocal:"",exceptions:[]}}}}));
 await json(await page.request.post(`${root}/exams/${draft.id}/publish`,{data:{revision:draft.revision}}));
 let attempt=await json(await learner.request.post(`${root}/participation/${draft.id}/start`,{data:{requestId:randomUUID()}}));
 attempt=await json(await learner.request.put(`${root}/attempts/${attempt.id}`,{data:{requestId:randomUUID(),expectedRevision:attempt.revision,questionId:question.id,answer:{text:"PRIVATE CANDIDATE ANSWER",fileIds:[]}}}));
 await json(await learner.request.post(`${root}/attempts/${attempt.id}/submit`,{data:{revision:attempt.revision}}));
 const api=`${root}/exam-analysis/${draft.id}`,path=`/workspace/school/analysis/${draft.id}`;
 let initial=await json(await page.request.get(api));assert.equal(initial.questions[0].rubric.captured,0);assert.equal(initial.questions[0].rubric.unavailable,1);
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();await page.getByText("هنوز سابقهٔ منتشرشدهٔ ریزمعیار",{exact:false}).waitFor();await capture("unavailable");
 const queue=await json(await page.request.get(`${root}/marking?exam=${draft.id}`)),sheetID=queue.items[0].id,markAPI=`${root}/marking/${sheetID}`;
 let sheet=await json(await page.request.get(markAPI));sheet=await json(await page.request.post(markAPI+"/assess/"+question.id,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,scores:{method:0,quality:60},reason:"ارزیابی اولیه",feedback:"بازخورد عمومی"}}));
 const releaseRequest={requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار ریزمعیار"};await json(await page.request.post(markAPI+"/publish",{data:releaseRequest}));await json(await page.request.post(markAPI+"/publish",{data:releaseRequest}));
 const first=await json(await page.request.get(api));assert.equal(first.questions[0].rubric.captured,1);assert.equal(first.questions[0].rubric.groups[0].criteria[0].meanPercent,null);
 const result=await json(await learner.request.get(`${root}/attempts/${attempt.id}/result`));for(const secret of ["PRIVATE","criteria","guide","modelResponse"]){assert.ok(!JSON.stringify(result).includes(secret));assert.ok(!JSON.stringify(first).includes(secret==="criteria"?"modelResponse":secret))}
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();await capture("insufficient");
 assert.match(attempt.id,/^[a-f0-9-]{36}$/);assert.match(sheetID,/^[a-f0-9-]{36}$/);
 execFileSync("docker",["exec","-i","arezo-builder-acceptance-db","psql","-U","postgres","-d",db.pathname.slice(1),"-v","ON_ERROR_STOP=1"],{input:`DO $$ DECLARE aid bigint; attempt_uuid uuid; sheet_uuid uuid; BEGIN FOR n IN 1..11 LOOP
 INSERT INTO accounts(username,display_name,password_hash) VALUES('rubric-fixture-'||gen_random_uuid(),'دادهٔ ساختگی پذیرش','unused') RETURNING id INTO aid;
 INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) SELECT center,exam_id,aid,1,gen_random_uuid(),questions,answers,due_at,clock_timestamp(),gen_random_uuid(),'manual','isolated-fixture' FROM exam_attempts WHERE center='school' AND id='${attempt.id}' RETURNING id INTO attempt_uuid;
 SELECT id INTO sheet_uuid FROM marking_sheets WHERE center='school' AND attempt_id=attempt_uuid;
 INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,sheet_uuid,1,1,payload FROM marking_releases WHERE center='school' AND sheet_id='${sheetID}' AND version=1;
 IF n!=11 THEN INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version) SELECT center,attempt_uuid,question_id,question_version FROM exam_question_presentations WHERE center='school' AND attempt_id='${attempt.id}'; END IF;
 IF n!=10 THEN INSERT INTO marking_release_rubrics SELECT center,sheet_uuid,release_version,question_id,question_version,definition_hash,criteria FROM marking_release_rubrics WHERE center='school' AND sheet_id='${sheetID}' AND release_version=1; END IF;
 END LOOP; END $$;`,encoding:"utf8",stdio:["pipe","pipe","pipe"]});
 const enough=await json(await page.request.get(api)),rubric=enough.questions[0].rubric;assert.equal(enough.submitted,12);assert.equal(enough.questions[0].observed,11);assert.equal(rubric.captured,10);assert.equal(rubric.unavailable,1);assert.equal(rubric.groups[0].sample,10);assert.equal(rubric.groups[0].criteria[0].zero,10);assert.equal(rubric.groups[0].criteria[0].meanPercent,0);assert.equal(rubric.groups[0].criteria[1].full,10);assert.equal(rubric.groups[0].criteria[1].meanPercent,100);
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();await capture("sufficient");
 // A new bank version cannot alter the published exam's definition.
 const edited=await json(await page.request.put(root+"/questions/"+question.id,{data:{requestId:randomUUID(),expectedVersion:1,content,structuredKey:{...key,criteria:key.criteria.map(c=>({...c,title:"NEW BANK RUBRIC "+c.title}))}}}));assert.equal(edited.version,2);
 sheet=await json(await page.request.get(markAPI));sheet=await json(await page.request.post(markAPI+"/assess/"+question.id,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,scores:{method:20,quality:60},reason:"اصلاح پس از انتشار",feedback:"اصلاح عمومی"}}));
 const before=await json(await page.request.get(api));assert.equal(before.questions[0].rubric.groups[0].criteria[0].meanPercent,0);assert.ok(!JSON.stringify(before).includes("NEW BANK RUBRIC"));
 await json(await page.request.post(markAPI+"/publish",{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار اصلاح مستقل"}}));
 const after=await json(await page.request.get(api));assert.equal(after.questions[0].rubric.groups[0].criteria[0].meanScore100,2);assert.equal(after.questions[0].rubric.groups[0].criteria[0].meanPercent,5);
 const old=await json(await learner.request.get(`${root}/attempts/${attempt.id}/result?version=1`));assert.equal(old.report.score100,60);assert.equal((await learner.request.get(api)).status(),403);
 await fs.writeFile("/tmp/arezo-rubric-result.json",JSON.stringify({exam:draft.id,title,before,after},null,2));assert.deepEqual(errors,[]);
 }finally{await context.close()}
});
