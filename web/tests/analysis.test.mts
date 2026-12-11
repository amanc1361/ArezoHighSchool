import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Page, type APIResponse } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";

test("analysis excludes unpresented snapshots and preserves released results",{timeout:180000},async()=>{
 assert.equal(process.env.AREZO_ANALYSIS_TEST_WRITES,"isolated");const db=new URL(process.env.DATABASE_URL!);assert.equal(db.hostname,"127.0.0.1");assert.equal(db.port,"15439");assert.match(db.pathname,/^\/arezo_analysis_phase4_/);
 const baseURL=process.env.AREZO_TEST_WEB_URL!;assert.equal(new URL(baseURL).port,"3117");
 const context=await chromium.launchPersistentContext(fileURLToPath(new URL("../../.taste-skill/chrome-analysis-acceptance",import.meta.url)),{executablePath:process.env.CHROME_BIN,headless:true,args:["--no-sandbox"],baseURL,viewport:{width:1440,height:1000}});
 const page=context.pages()[0],learner=await context.browser()!.newPage({baseURL});const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 async function json(r:APIResponse){assert.equal(r.status(),200,await r.text());return r.json()}
 async function login(p:Page,user:string){await p.goto("/login/school");await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);await p.getByLabel("رمز عبور",{exact:true}).fill("Arezo-demo-1405");await p.getByRole("button",{name:"ورود",exact:true}).click();await p.waitForURL("**/workspace/school")}
 function local(offset:number){const ps=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(Date.now()+offset));const v=(k:string)=>ps.find(p=>p.type===k)?.value;return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`}
 try{
 await login(page,"manager");await login(learner,"sara");const refs=await educationReferences(page.request),root="/api/centers/school",title="پذیرش تحلیل "+randomUUID().slice(0,8),questions:any[]=[];
 for(let n=0;n<3;n++)questions.push(await json(await page.request.post(root+"/questions",{data:{requestId:randomUUID(),expectedVersion:0,content:{kind:n===0?"multiple_choice":"single_choice",formatVersion:1,body:{options:[{id:"a",text:"گزینهٔ اول با توضیح طولانی برای بررسی خوانایی و شکستن متن در نمایشگر کوچک"},{id:"b",text:"گزینهٔ دوم"}],fixedOrder:false},prompt:["ارائه و پاسخ درست","فقط در snapshot؛ بدون ارائه","ارائه و پاسخ سفید"][n],choices:[],imageId:"",alt:"",courseId:refs.course.id,topicId:refs.topic.id,subject:"",topic:"",skill:title,source:"پذیرش مستقل",difficulty:"medium",points100:100,fixedOptions:false},structuredKey:{correct:n===0?["a","b"]:["a"]}}})));
 const draft=await json(await page.request.post(root+"/exams",{data:{requestId:randomUUID(),expectedRevision:0,content:{title,instructions:"تحلیل مستقل",opensLocal:local(-3600000),closesLocal:local(7200000),minutes:30,groups:[],users:["sara"],questions:questions.map(q=>({id:q.id,version:q.version})),rules:{attempts:1,shuffleQuestions:false,shuffleOptions:false,backtracking:true,resultMode:"manual",resultLocal:"",exceptions:[]}}}}));
 await json(await page.request.post(`${root}/exams/${draft.id}/publish`,{data:{revision:draft.revision}}));
 let attempt=await json(await learner.request.post(`${root}/participation/${draft.id}/start`,{data:{requestId:randomUUID()}}));
 attempt=await json(await learner.request.put(`${root}/attempts/${attempt.id}`,{data:{requestId:randomUUID(),expectedRevision:attempt.revision,questionId:questions[0].id,answer:{selected:["b","a"]},nextPosition:2}}));
 await json(await learner.request.post(`${root}/attempts/${attempt.id}/submit`,{data:{revision:attempt.revision}}));
 const queue=await json(await page.request.get(`${root}/marking?exam=${draft.id}`)),sheetID=queue.items[0].id;
 const sheet=await json(await page.request.get(`${root}/marking/${sheetID}`));await json(await page.request.post(`${root}/marking/${sheetID}/publish`,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار برای تحلیل"}}));
 const api=`${root}/exam-analysis/${draft.id}`,path=`/workspace/school/analysis/${draft.id}`,data=await json(await page.request.get(api));
 assert.equal(data.submitted,1);assert.equal(data.questions[0].observed,1);assert.equal(data.questions[0].correct,1);assert.equal(data.questions[1].observed,0);assert.equal(data.questions[1].excluded,1);assert.equal(data.questions[2].blank,1);assert.equal(data.questions[0].correctPercent,null);
 assert.equal((await learner.request.get(api)).status(),403);assert.equal((await page.request.get(api+"?keyVersion=99")).status(),422);assert.equal((await page.request.get(api+"?keyVersion=invalid")).status(),422);
 for(const key of ["accountId","attemptId","structuredKey","feedback","answer_key"])assert.ok(!JSON.stringify(data).includes(key));
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();assert.equal(await page.locator(".analysis-status").filter({hasText:"دادهٔ ناکافی"}).count(),3);
 assert.equal(data.scores.released,1);assert.equal(data.scores.pending,0);assert.equal(data.scores.meanPercent,null);assert.equal(data.questions[0].options[0].count,1);assert.equal(data.questions[0].options[0].percent,null);assert.equal(await page.locator(".analysis-bar").count(),0);
 await page.getByLabel("نسخهٔ کلید",{exact:true}).selectOption("0");await page.getByRole("button",{name:"نمایش تحلیل",exact:true}).click();await page.waitForURL("**?keyVersion=0");await page.getByRole("heading",{name:title,exact:true}).waitFor();await page.getByText("دادهٔ ناکافی",{exact:true}).first().waitFor();
 const out=fileURLToPath(new URL("../../.impeccable/review/",import.meta.url));await fs.mkdir(out,{recursive:true});
 for(const [width,label] of [[1440,"desktop"],[1024,"tablet"],[390,"mobile"],[320,"small"]] as const){await page.setViewportSize({width,height:1000});await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);await page.evaluate(()=>scrollTo(0,0));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--action").trim()),"#712272");await page.screenshot({path:out+`analysis-${label}.png`,fullPage:true})}
 // The real API flow above creates the source attempt/release. Add nine
 // isolated storage fixtures to exercise the 10-sample render threshold.
 assert.match(attempt.id,/^[a-f0-9-]{36}$/);assert.match(sheetID,/^[a-f0-9-]{36}$/);
 execFileSync("docker",["exec","-i","arezo-builder-acceptance-db","psql","-U","postgres","-d",db.pathname.slice(1),"-v","ON_ERROR_STOP=1"],{input:`DO $$ DECLARE aid bigint; attempt_uuid uuid; sheet_uuid uuid; BEGIN FOR n IN 1..9 LOOP
 INSERT INTO accounts(username,display_name,password_hash) VALUES('distribution-fixture-'||gen_random_uuid(),'دادهٔ ساختگی پذیرش','unused') RETURNING id INTO aid;
 INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest)
 SELECT center,exam_id,aid,1,gen_random_uuid(),questions,answers,due_at,clock_timestamp(),gen_random_uuid(),'manual','isolated-fixture' FROM exam_attempts WHERE center='school' AND id='${attempt.id}' RETURNING id INTO attempt_uuid;
 INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version) SELECT center,attempt_uuid,question_id,question_version FROM exam_question_presentations WHERE center='school' AND attempt_id='${attempt.id}';
 SELECT id INTO sheet_uuid FROM marking_sheets WHERE center='school' AND attempt_id=attempt_uuid;
 INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,sheet_uuid,1,1,payload FROM marking_releases WHERE center='school' AND sheet_id='${sheetID}' AND version=1;
 END LOOP; END $$;`,encoding:"utf8",stdio:["pipe","pipe","pipe"]});
 const enough=await json(await page.request.get(api));assert.equal(enough.submitted,10);assert.equal(enough.scores.released,10);assert.equal(enough.scores.bands.find((b:any)=>b.id==="25-to-50").count,10);assert.equal(enough.scores.bands.find((b:any)=>b.id==="25-to-50").percent,100);
 assert.equal(enough.questions[0].options[0].percent,100);assert.equal(enough.questions[0].options[1].percent,100);assert.equal(enough.questions[1].options[0].percent,null);assert.equal(enough.questions[2].options[0].percent,0);
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();await page.getByText("هر هنرجو می‌تواند چند گزینه انتخاب کند",{exact:false}).waitFor();
 for(const [width,label] of [[1440,"desktop"],[390,"mobile"],[320,"small"]] as const){
  await page.setViewportSize({width,height:1000});await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();scrollTo(0,0)});
  await page.screenshot({path:out+`distribution-full-${label}.png`,fullPage:true});
  await page.locator(".analysis-score-distribution").screenshot({path:out+`distribution-scores-${label}.png`});
  await page.locator(".analysis-question").first().screenshot({path:out+`distribution-options-${label}.png`});
 }
 const preview=await json(await page.request.post(`${root}/regrading/${draft.id}/preview`,{data:{requestId:randomUUID(),expectedKeyVersion:0,changes:[{questionId:questions[0].id,key:{correct:["b"]}}],reason:"بررسی تفکیک توزیع با نسخهٔ کلید"}}));
 await json(await page.request.post(`${root}/regrading/batches/${preview.id}/apply`,{data:{confirmed:true}}));
 const unpublished=await json(await page.request.get(api));assert.equal(unpublished.keyVersion,1);assert.equal(unpublished.scores.released,0);assert.equal(unpublished.scores.pending,10);
 const revised=await json(await page.request.get(`${root}/marking/${sheetID}`));await json(await page.request.post(`${root}/marking/${sheetID}/publish`,{data:{requestId:randomUUID(),expectedRevision:revised.revision,reason:"انتشار مستقل کلید جدید"}}));
 const current=await json(await page.request.get(api)),historic=await json(await page.request.get(api+"?keyVersion=0"));assert.equal(current.scores.released,1);assert.equal(current.scores.pending,9);assert.equal(current.scores.meanPercent,null);assert.equal(historic.scores.released,10);assert.equal(historic.scores.bands.find((b:any)=>b.id==="25-to-50").count,10);
 await page.goto(path);await page.getByRole("heading",{name:title,exact:true}).waitFor();assert.equal(await page.locator(".analysis-score-distribution .analysis-bar").count(),0);
 await page.setViewportSize({width:390,height:1000});await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();scrollTo(0,0)});await page.screenshot({path:out+"distribution-pending-full-mobile.png",fullPage:true});await page.locator(".analysis-score-distribution").screenshot({path:out+"distribution-pending-mobile.png"});
 await page.getByRole("link",{name:"آزمون‌های قابل تحلیل",exact:true}).click();await page.getByRole("heading",{name:"تحلیل آزمون",exact:true}).waitFor();await page.getByRole("link",{name:`مشاهدهٔ تحلیل «${title}»`,exact:true}).waitFor();
 await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:out+"analysis-catalog-desktop.png",fullPage:true});
 await fs.writeFile("/tmp/arezo-analysis-result.json",JSON.stringify({exam:draft.id,title,data},null,2));assert.deepEqual(errors,[]);
 }finally{await context.close()}
});
