import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Page, type APIResponse } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";

test("historical group comparison, overlap, unknown, empty and published key versions",{timeout:240000},async()=>{
 assert.equal(process.env.AREZO_ANALYSIS_TEST_WRITES,"isolated");const db=new URL(process.env.DATABASE_URL!);assert.equal(db.hostname,"127.0.0.1");assert.equal(db.port,"15439");assert.equal(db.pathname,"/arezo_analysis_phase4_groups_20261211");
 const baseURL=process.env.AREZO_TEST_WEB_URL!;assert.equal(new URL(baseURL).port,"3117");
 function sql(input:string){return execFileSync("docker",["exec","-i","arezo-builder-acceptance-db","psql","-U","postgres","-d",db.pathname.slice(1),"-v","ON_ERROR_STOP=1","-At"],{input,encoding:"utf8",stdio:["pipe","pipe","pipe"]})}
 const oldFlag=sql("SELECT candidate_groups_enabled FROM centers WHERE slug='school'").trim();assert.ok(["t","f"].includes(oldFlag));
 const context=await chromium.launchPersistentContext(fileURLToPath(new URL("../../.taste-skill/chrome-comparison-acceptance",import.meta.url)),{executablePath:process.env.CHROME_BIN,headless:true,args:["--no-sandbox"],baseURL,viewport:{width:1440,height:1000}});
 const page=context.pages()[0],learner=await context.browser()!.newPage({baseURL});const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 async function json(r:APIResponse){assert.equal(r.status(),200,await r.text());return r.json()}
 async function login(p:Page,user:string){await p.goto("/login/school");await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);await p.getByLabel("رمز عبور",{exact:true}).fill("Arezo-demo-1405");await p.getByRole("button",{name:"ورود",exact:true}).click();await p.waitForURL("**/workspace/school")}
 function local(offset:number){const ps=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(Date.now()+offset));const v=(k:string)=>ps.find(p=>p.type===k)?.value;return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`}
 const out=fileURLToPath(new URL("../../.impeccable/review/",import.meta.url));await fs.mkdir(out,{recursive:true});
 async function capture(state:string){for(const [width,label] of [[1440,"desktop"],[1024,"tablet"],[768,"narrow-tablet"],[390,"mobile"],[320,"small"]] as const){await page.setViewportSize({width,height:1000});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();scrollTo(0,0)});await page.waitForTimeout(200);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--action").trim()),"#712272");await page.screenshot({path:out+`comparison-${state}-${label}.png`,fullPage:true})}}
 let original:any=null;let createdGroupIDs:string[]=[];
 const root="/api/centers/school",policyAPI=root+"/group-policy";
 try{
 sql("INSERT INTO center_policies(center) VALUES('school') ON CONFLICT DO NOTHING; UPDATE centers SET candidate_groups_enabled=true WHERE slug='school';");
 await login(page,"manager");await login(learner,"sara");original=await json(await page.request.get(policyAPI));
 const tag=randomUUID().slice(0,8),title="پذیرش مقایسه گروه‌ها "+tag;
 const ga={id:randomUUID(),title:"گروه طراحی و تحلیل آثار هنری با تمرکز بر فرایند اجرا و ارائهٔ مستندات "+tag,members:["sara"],features:["exam.participate"]},gb={id:randomUUID(),title:"گروه مهارت‌های اجرا "+tag,members:["sara"],features:["exam.participate"]};
 createdGroupIDs=[ga.id,gb.id];
 let policy={...original,enabled:Array.from(new Set([...original.enabled,"exam.participate"])),groups:[...original.groups,ga,gb],individuals:[...original.individuals.filter((i:any)=>!(i.username==="sara"&&i.feature==="exam.participate")),{username:"sara",feature:"exam.participate",allowed:true}]};assert.equal((await page.request.put(policyAPI,{data:policy})).status(),204);
 const refs=await educationReferences(page.request);
 const q=await json(await page.request.post(root+"/questions",{data:{requestId:randomUUID(),expectedVersion:0,content:{kind:"single_choice",formatVersion:1,body:{options:[{id:"a",text:"اول"},{id:"b",text:"دوم"}],fixedOrder:false},prompt:"انتخاب روش اجرا",choices:[],imageId:"",alt:"",courseId:refs.course.id,topicId:refs.topic.id,subject:"",topic:"",skill:title,source:"پذیرش مستقل",difficulty:"medium",points100:100,fixedOptions:false},structuredKey:{correct:["a"]}}}));
 const content={title,instructions:"مقایسه گروه‌ها",opensLocal:local(-3600000),closesLocal:local(7200000),minutes:30,groups:[],users:["sara"],questions:[{id:q.id,version:1}],rules:{attempts:2,shuffleQuestions:false,shuffleOptions:false,backtracking:true,resultMode:"manual",resultLocal:"",exceptions:[]}};
 async function makeExam(name:string){const draft=await json(await page.request.post(root+"/exams",{data:{requestId:randomUUID(),expectedRevision:0,content:{...content,title:name}}}));await json(await page.request.post(`${root}/exams/${draft.id}/publish`,{data:{revision:draft.revision}}));return draft}
 const exam=await makeExam(title),api=`${root}/exam-analysis/${exam.id}/groups`,path=`/workspace/school/analysis/${exam.id}/groups`;
 await page.goto(path);await page.getByRole("heading",{name:"مقایسهٔ گروه‌ها",exact:true}).waitFor();await page.getByText("هنوز داده‌ای برای مقایسه وجود ندارد",{exact:true}).waitFor();await capture("empty");
 const requestId=randomUUID();let attempt=await json(await learner.request.post(`${root}/participation/${exam.id}/start`,{data:{requestId}}));
 const changedTitle="نام ویرایش‌شده پس از شروع "+tag;
 const currentPolicy=await json(await page.request.get(policyAPI));policy={...currentPolicy,groups:currentPolicy.groups.map((g:any)=>g.id===ga.id?{...g,title:changedTitle,members:[]}:g.id===gb.id?{...g,members:[]}:g)};assert.equal((await page.request.put(policyAPI,{data:policy})).status(),204);
 const retry=await json(await learner.request.post(`${root}/participation/${exam.id}/start`,{data:{requestId}}));assert.equal(retry.id,attempt.id);
 attempt=await json(await learner.request.put(`${root}/attempts/${attempt.id}`,{data:{requestId:randomUUID(),expectedRevision:attempt.revision,questionId:q.id,answer:{selected:["a"]}}}));await json(await learner.request.post(`${root}/attempts/${attempt.id}/submit`,{data:{revision:attempt.revision}}));
 const queue=await json(await page.request.get(`${root}/marking?exam=${exam.id}`)),sheetID=queue.items[0].id;let sheet=await json(await page.request.get(`${root}/marking/${sheetID}`));await json(await page.request.post(`${root}/marking/${sheetID}/publish`,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار اولیهٔ مقایسه"}}));
 const first=await json(await page.request.get(api));assert.equal(first.snapshotted,1);assert.equal(first.overlapping,1);assert.equal(first.items.length,2);assert.ok(first.items.some((g:any)=>g.title===ga.title));assert.ok(!first.items.some((g:any)=>g.title===changedTitle));assert.ok(first.items.every((g:any)=>g.meanPercent===null));
 await page.goto(path);await page.getByRole("heading",{name:"مقایسهٔ گروه‌ها",exact:true}).waitFor();await capture("insufficient");
 // A second real attempt captures a known empty membership and replaces the
 // earlier submission in the per-learner comparison cohort.
 const second=await json(await learner.request.post(`${root}/participation/${exam.id}/start`,{data:{requestId:randomUUID()}}));await json(await learner.request.post(`${root}/attempts/${second.id}/submit`,{data:{revision:second.revision}}));
 const queue2=await json(await page.request.get(`${root}/marking?exam=${exam.id}`)),sheet2=queue2.items.find((i:any)=>i.id!==sheetID).id;sheet=await json(await page.request.get(`${root}/marking/${sheet2}`));await json(await page.request.post(`${root}/marking/${sheet2}/publish`,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار تلاش دوم"}}));
 const knownEmpty=await json(await page.request.get(api));assert.equal(knownEmpty.items.length,1);assert.equal(knownEmpty.items[0].ungrouped,true);assert.equal(knownEmpty.unknown,0);
 for(const id of [exam.id,attempt.id,sheetID,q.id,ga.id,gb.id])assert.match(id,/^[a-f0-9-]{36}$/);
 const duplicate= randomUUID(), small=randomUUID();
 const groupsA=JSON.stringify([{id:ga.id,title:ga.title}]),groupsB=JSON.stringify([{id:gb.id,title:gb.title}]),both=JSON.stringify([{id:ga.id,title:ga.title},{id:gb.id,title:gb.title}]);
 // Controlled storage fixtures make sample size, overlap and historical gaps
 // observable; they do not represent 39 independent browser executions.
 sql(`DO $$ DECLARE aid bigint; attempt_uuid uuid; sheet_uuid uuid; member_groups jsonb; points integer; response jsonb; snapshots jsonb; BEGIN FOR n IN 1..39 LOOP
 INSERT INTO accounts(username,display_name,password_hash) VALUES('groups-fixture-'||gen_random_uuid(),'دادهٔ ساختگی پذیرش','unused') RETURNING id INTO aid;
 member_groups:=CASE WHEN n<=10 OR n IN(25,26) THEN '${groupsA}'::jsonb WHEN n<=20 THEN '${groupsB}'::jsonb WHEN n=21 THEN '${both}'::jsonb WHEN n=23 THEN '[]'::jsonb WHEN n=24 THEN '${JSON.stringify([{id:small,title:"گروه کم‌نمونه "+tag}])}'::jsonb WHEN n=27 THEN '${JSON.stringify([{id:ga.id,title:changedTitle}])}'::jsonb WHEN n=28 THEN '${JSON.stringify([{id:duplicate,title:ga.title}])}'::jsonb ELSE jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','گروه تکمیلی '||n)) END;
 points:=CASE WHEN n<=10 AND n%2=0 OR n BETWEEN 11 AND 20 THEN 0 ELSE 100 END;
 SELECT questions,answers INTO snapshots,response FROM exam_attempts WHERE center='school' AND id='${attempt.id}';IF n=26 THEN snapshots:=jsonb_set(snapshots,'{0,version}','2'); END IF;
 IF points=0 THEN response:=jsonb_set(response,ARRAY['${q.id}'],'{"selected":["b"]}'::jsonb); END IF;
 INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) SELECT center,exam_id,aid,1,gen_random_uuid(),snapshots,response,due_at,clock_timestamp(),gen_random_uuid(),'manual','isolated-fixture' FROM exam_attempts WHERE center='school' AND id='${attempt.id}' RETURNING id INTO attempt_uuid;
 IF n!=22 THEN INSERT INTO exam_attempt_group_snapshots(center,attempt_id,groups) VALUES('school',attempt_uuid,member_groups); END IF;
 SELECT id INTO sheet_uuid FROM marking_sheets WHERE center='school' AND attempt_id=attempt_uuid;
 IF n!=25 THEN INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,sheet_uuid,1,1,jsonb_set(jsonb_set(payload,'{score100}',to_jsonb(points)),'{rows,0,score100}',to_jsonb(points)) FROM marking_releases WHERE center='school' AND sheet_id='${sheetID}' AND version=1; END IF;
 END LOOP; END $$;`);
 const enough=await json(await page.request.get(api));assert.equal(enough.submitted,40);assert.equal(enough.snapshotted,39);assert.equal(enough.unknown,1);assert.equal(enough.overlapping,1);assert.equal(enough.total,17);assert.equal(enough.pageSize,10);
 const page2=await json(await page.request.get(api+"?page=2")),all=[...enough.items,...page2.items],a=all.find((g:any)=>g.title===ga.title&&g.participants===13),b=all.find((g:any)=>g.title===gb.title);
 assert.equal(a.released,11);assert.equal(a.pending,2);assert.ok(Math.abs(a.meanPercent-600/11)<1e-10);assert.equal(b.released,11);assert.ok(Math.abs(b.meanPercent-100/11)<1e-10);assert.equal(all.filter((g:any)=>g.title===ga.title).length,2);assert.ok(all.filter((g:any)=>g.title===ga.title).every((g:any)=>g.variant>0));assert.equal(all.find((g:any)=>g.ungrouped).participants,2);
 for(const key of ["accountId","attemptId","feedback","structuredKey","PRIVATE"])assert.ok(!JSON.stringify(enough).includes(key));assert.equal((await learner.request.get(api)).status(),403);assert.equal((await page.request.get(api+"?keyVersion=bad")).status(),422);
 await page.goto(`/workspace/school/analysis/${exam.id}`);await page.getByRole("heading",{name:title,exact:true}).waitFor();await page.getByRole("link",{name:"مقایسهٔ گروه‌ها",exact:true}).click();await page.getByRole("heading",{name:"مقایسهٔ گروه‌ها",exact:true}).waitFor();await capture("sufficient");
 await page.locator(".comparison-method summary").press("Enter");assert.notEqual(await page.locator(".comparison-method").getAttribute("open"),null);await capture("method");await page.locator(".comparison-method summary").press("Enter");
 await page.getByRole("link",{name:/بعدی/}).click();await page.waitForURL("**page=2**");await page.locator(".comparison-record").first().waitFor();assert.equal(await page.locator(".comparison-record").count(),7);await capture("published");
 const historic=await makeExam(title+" بدون سابقه");assert.match(historic.id,/^[a-f0-9-]{36}$/);
 sql(`DO $$ DECLARE aid bigint; a uuid; s uuid; BEGIN INSERT INTO accounts(username,display_name,password_hash) VALUES('historic-groups-'||gen_random_uuid(),'fixture','unused') RETURNING id INTO aid;
 INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) SELECT center,'${historic.id}'::uuid,aid,1,gen_random_uuid(),questions,answers,due_at,clock_timestamp(),gen_random_uuid(),'manual','historical-fixture' FROM exam_attempts WHERE center='school' AND id='${attempt.id}' RETURNING id INTO a;
 SELECT id INTO s FROM marking_sheets WHERE center='school' AND attempt_id=a;
 INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,s,1,1,payload FROM marking_releases WHERE center='school' AND sheet_id='${sheetID}' AND version=1;END $$;`);
 const unknown=await json(await page.request.get(`${root}/exam-analysis/${historic.id}/groups`));assert.equal(unknown.unknown,1);assert.equal(unknown.items.length,0);
 await page.goto(`/workspace/school/analysis/${historic.id}/groups`);await page.getByText("سابقهٔ گروه برای این تلاش‌ها موجود نیست",{exact:true}).waitFor();await capture("unknown");
 const preview=await json(await page.request.post(`${root}/regrading/${exam.id}/preview`,{data:{requestId:randomUUID(),expectedKeyVersion:0,changes:[{questionId:q.id,key:{correct:["b"]}}],reason:"تفکیک نسخه در مقایسه"}}));await json(await page.request.post(`${root}/regrading/batches/${preview.id}/apply`,{data:{confirmed:true}}));
 sheet=await json(await page.request.get(`${root}/marking/${sheet2}`));await json(await page.request.post(`${root}/marking/${sheet2}/publish`,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار مستقل کلید جدید"}}));
 const newKey=await json(await page.request.get(api+"?page=2")),old=await json(await page.request.get(api+"?keyVersion=0"));assert.deepEqual(old.items,enough.items);assert.equal(newKey.items.find((g:any)=>g.ungrouped).released,1);assert.ok(newKey.items.every((g:any)=>g.meanPercent===null));
 await page.goto(path);await page.getByLabel("نسخهٔ کلید کارنامه",{exact:true}).selectOption("0");await page.getByRole("button",{name:"اعمال نسخهٔ کلید",exact:true}).click();await page.waitForURL("**keyVersion=0");await page.locator(".comparison-record").first().waitFor();assert.equal(await page.getByLabel("نسخهٔ کلید کارنامه",{exact:true}).inputValue(),"0");
 await fs.writeFile("/tmp/arezo-comparison-result.json",JSON.stringify({exam:exam.id,title,enough,page2,newKey},null,2));assert.deepEqual(errors,[]);
 }catch(error){console.error(error);throw error;}finally{
  try{
  for(const id of createdGroupIDs){assert.match(id,/^[a-f0-9-]{36}$/);sql(`UPDATE candidate_groups SET deleted_at=clock_timestamp() WHERE center='school' AND id='${id}';`)}
  if(original){const current=await json(await page.request.get(policyAPI));assert.equal((await page.request.put(policyAPI,{data:{...original,revision:current.revision}})).status(),204)}
  }finally{sql(`UPDATE centers SET candidate_groups_enabled=${oldFlag==="t"?"true":"false"} WHERE slug='school';`);
  await learner.context().close();await context.close();}
 }
});
