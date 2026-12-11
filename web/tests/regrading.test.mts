import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Page, type APIResponse } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";

test("regrade impact, acknowledgement retries, old releases and stale previews", { timeout: 240000 }, async () => {
 assert.equal(process.env.AREZO_REGRADE_TEST_WRITES, "isolated");
 const db=new URL(process.env.DATABASE_URL!); assert.equal(db.hostname,"127.0.0.1"); assert.equal(db.port,"15439"); assert.match(db.pathname,/^\/arezo_regrade_phase4_/);
 const baseURL=process.env.AREZO_TEST_WEB_URL!;assert.equal(new URL(baseURL).port,"3113");
 const dir="/tmp/arezo-regrade-acceptance";await fs.mkdir(dir,{recursive:true});
 const context=await chromium.launchPersistentContext(fileURLToPath(new URL("../../.taste-skill/chrome-regrade-acceptance",import.meta.url)),{executablePath:process.env.CHROME_BIN,headless:true,args:["--no-sandbox"],baseURL,viewport:{width:1440,height:1000}});
 const page=context.pages()[0],errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 const learner=await context.browser()!.newPage({baseURL,viewport:{width:390,height:844}});
 async function captureState(name:string){
 const shots=fileURLToPath(new URL("../../.impeccable/review/",import.meta.url));await fs.mkdir(shots,{recursive:true});
 for(const [width,label] of [[1440,"desktop"],[390,"mobile"]] as const){
  await page.setViewportSize({width,height:900});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(250);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:shots+`regrading-${name}-${label}.png`,fullPage:true});
 }
 await page.setViewportSize({width:1440,height:1000});
 }
 async function json(r:APIResponse){assert.equal(r.status(),200,await r.text());return r.json();}
 async function login(p:Page,user:string){await p.goto("/login/school");await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);await p.getByLabel("رمز عبور",{exact:true}).fill("Arezo-demo-1405");await p.getByRole("button",{name:"ورود",exact:true}).click();await p.waitForURL("**/workspace/school");}
 function local(offset:number){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(Date.now()+offset));const v=(key:string)=>parts.find(p=>p.type===key)?.value;return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;}
 try{
 await login(page,"manager");const refs=await educationReferences(page.request),root="/api/centers/school",title="پذیرش بازتصحیح "+randomUUID().slice(0,8);
 const image=await page.request.post(root+"/questions/images",{multipart:{image:{name:"reference.png",mimeType:"image/png",buffer:await fs.readFile(new URL("./fixtures/question.png",import.meta.url))}}});assert.equal(image.status(),201);const imageID=(await image.json()).id;
 const formats=JSON.parse(await fs.readFile(new URL("../../backend/internal/questions/testdata/formats.json",import.meta.url),"utf8"));
 const wanted=formats.filter((f:{kind:string})=>!["file","artwork"].includes(f.kind));const questions:any[]=[];
 for(const f of wanted){questions.push(await json(await page.request.post(root+"/questions",{data:{requestId:randomUUID(),expectedVersion:0,content:{kind:f.kind,formatVersion:1,body:f.body,prompt:"پذیرش "+f.kind,choices:[],imageId:f.kind==="single_choice"?imageID:"",alt:f.kind==="single_choice"?"تصویر سؤال بازتصحیح":"",courseId:refs.course.id,topicId:refs.topic.id,subject:"",topic:"",skill:title,source:"پذیرش مستقل",difficulty:"medium",points100:100,fixedOptions:false},structuredKey:f.key}})))}
 const draft=await json(await page.request.post(root+"/exams",{data:{requestId:randomUUID(),expectedRevision:0,content:{title,instructions:"بازتصحیح مستقل",opensLocal:local(-3600000),closesLocal:local(7200000),minutes:30,groups:[],users:["sara"],questions:questions.map(q=>({id:q.id,version:q.version})),rules:{attempts:1,shuffleQuestions:false,shuffleOptions:false,backtracking:true,resultMode:"manual",resultLocal:"",exceptions:[]}}}}));
 await json(await page.request.post(`${root}/exams/${draft.id}/publish`,{data:{revision:draft.revision}}));
 await login(learner,"sara");let attempt=await json(await learner.request.post(`${root}/participation/${draft.id}/start`,{data:{requestId:randomUUID()}}));
 const answers:Record<string,unknown>={single_choice:{selected:["b"]},multiple_choice:{selected:["a","b"]},true_false:{values:{p:false}},true_false_set:{values:{a:true,b:false}},fill_blanks:{values:{a:"PRIVATE ANSWER",b:"۱۲"}},short_answer:{values:{p:"PRIVATE ANSWER"}},essay:{text:"پاسخ تشریحی",fileIds:[]},matching:{pairs:{a:"y",b:"x"}}};
 for(const q of questions){ assert.ok(answers[q.content.kind], "missing answer for "+q.content.kind); const saved=await learner.request.put(`${root}/attempts/${attempt.id}`,{data:{requestId:randomUUID(),expectedRevision:attempt.revision,questionId:q.id,answer:answers[q.content.kind],nextPosition:Math.min(attempt.position+1,questions.length-1)}}); assert.equal(saved.status(),200,"save "+q.content.kind+": "+await saved.text());attempt=await saved.json(); }
 await json(await learner.request.post(`${root}/attempts/${attempt.id}/submit`,{data:{revision:attempt.revision}}));
 const queue=await json(await page.request.get(`${root}/marking?exam=${draft.id}`)),sheetID=queue.items[0].id,markAPI=`${root}/marking/${sheetID}`;
 let sheet=await json(await page.request.get(markAPI)),essay=questions.find(q=>q.content.kind==="essay");
 sheet=await json(await page.request.post(markAPI+"/assess/"+essay.id,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,scores:{p:60},reason:"ارزیابی اولیه",feedback:"دستی حفظ شود"}}));
 const before=await json(await page.request.post(markAPI+"/publish",{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"کارنامه اول"}}));assert.equal(before.score100,760);
 const regradeAPI=`${root}/regrading/${draft.id}`,editorPath=`/workspace/school/regrading/${draft.id}`;
 assert.equal((await learner.request.get(root+"/regrading")).status(),403);
 assert.equal((await learner.request.get(regradeAPI+"/images/"+imageID)).status(),403);
 assert.equal((await page.request.get(regradeAPI+"/images/"+imageID)).status(),200);
 await page.goto(editorPath);await page.getByRole("heading",{name:title,exact:true}).waitFor();assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--action").trim()),"#712272");
 for(const width of [1440,1024,390,320]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 await page.setViewportSize({width:1440,height:1000});
 const field=(kind:string)=>page.locator(".regrade-question").filter({has:page.getByText("پذیرش "+kind,{exact:true})});
 for(const kind of ["single_choice","multiple_choice","true_false","true_false_set","fill_blanks","short_answer","matching"])await field(kind).getByRole("checkbox",{name:/اصلاح سؤال/}).check();
 await field("single_choice").getByRole("radio",{name:/گزینهٔ ۱/}).check();
 await field("multiple_choice").getByRole("checkbox",{name:/گزینهٔ ۲/}).uncheck();
 await field("true_false").getByRole("radio",{name:"درست",exact:true}).check();
 await field("true_false_set").getByRole("group",{name:"گزارهٔ اول",exact:true}).getByRole("radio",{name:"نادرست",exact:true}).check();
 await field("fill_blanks").getByRole("textbox",{name:"جزء اول",exact:true}).fill("NEW");
 await field("short_answer").getByRole("textbox",{name:"پاسخ کوتاه",exact:true}).fill("NEW");
 await field("matching").getByRole("combobox",{name:"عبارت اول",exact:true}).selectOption("x");
 await field("matching").getByRole("combobox",{name:"عبارت دوم",exact:true}).selectOption("y");
 await page.getByRole("link",{name:"آزمون‌های بازتصحیح",exact:true}).click();assert.equal(new URL(page.url()).pathname,editorPath);await page.getByRole("status").filter({hasText:"پیش از خروج"}).waitFor();
 await page.getByRole("button",{name:"ساخت پیش‌نمایش اثر تغییر کلید",exact:true}).click();assert.equal(await page.locator('textarea[name="reason"]:invalid').count(),1);
 await page.getByLabel("دلیل اصلاح کلید (الزامی)",{exact:true}).fill("اصلاح کلید پس از بررسی مستقل");
 await captureState("fields");
 let lostPreview=true,created:any;const previewIDs:string[]=[];
 await page.route("**/regrading/*/preview",async route=>{previewIDs.push(route.request().postDataJSON().requestId);if(lostPreview){lostPreview=false;const r=await route.fetch();assert.equal(r.status(),200,await r.text());created=await r.json();await route.abort("failed");}else await route.continue()});
 await page.getByRole("button",{name:"ساخت پیش‌نمایش اثر تغییر کلید",exact:true}).click();await page.getByRole("button",{name:"تکرار همان پیش‌نمایش",exact:true}).waitFor();assert.ok(await page.locator('textarea[name="reason"]').isDisabled());
 await page.getByRole("button",{name:"تکرار همان پیش‌نمایش",exact:true}).click();await page.waitForURL("**/regrading/batches/*");assert.equal(page.url().split("/").at(-1),created.id);assert.equal(previewIDs[0],previewIDs[1]);assert.equal(created.rows[0].before100,760);assert.equal(created.rows[0].after100,160);
 await captureState("impact");
 let loseApply=true;await page.route("**/regrading/batches/*/apply",async route=>{if(loseApply){loseApply=false;const r=await route.fetch();assert.equal(r.status(),200,await r.text());await route.abort("failed");}else await route.continue()});
 await page.getByRole("checkbox",{name:/اثر این دسته را بررسی کردم/}).check();await page.getByRole("button",{name:"اعمال بازتصحیح گروهی",exact:true}).click();await page.getByRole("status").filter({hasText:"تأیید ثبت دریافت نشد"}).waitFor();
 await page.getByRole("button",{name:"اعمال بازتصحیح گروهی",exact:true}).click();await page.getByRole("status").filter({hasText:"نسخهٔ جدید کلید ثبت شده"}).waitFor();
 const old=await json(await learner.request.get(`${root}/attempts/${attempt.id}/result?version=1`));assert.equal(old.report.score100,760);assert.equal(old.report.keyVersion,0);assert.ok(!JSON.stringify(old).includes("PRIVATE ANSWER"));
 sheet=await json(await page.request.get(markAPI));assert.equal(sheet.publicationHeld,true);assert.equal(sheet.keyVersion,1);assert.equal(sheet.preview.score100,160);assert.equal(sheet.marks.find((m:any)=>m.questionId===essay.id).feedback,"دستی حفظ شود");
 const second=await json(await page.request.post(markAPI+"/publish",{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:"انتشار صریح نسخه دوم"}}));assert.equal(second.version,2);assert.equal(second.score100,160);assert.equal(second.keyVersion,1);
 const fresh=await json(await page.request.get(regradeAPI));
 const stale=await json(await page.request.post(regradeAPI+"/preview",{data:{requestId:randomUUID(),expectedKeyVersion:fresh.keyVersion,reason:"پیش‌نمایش قدیمی",changes:[{questionId:questions[0].id,key:{correct:["b"]}}]}}));
 await json(await page.request.post(markAPI+"/assess/"+essay.id,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,scores:{p:60},reason:"تغییر پس از پیش‌نمایش",feedback:"دستی حفظ شود"}}));
 await page.goto(`/workspace/school/regrading/batches/${stale.id}`);await page.getByRole("checkbox",{name:/اثر این دسته را بررسی کردم/}).check();await page.getByRole("button",{name:"اعمال بازتصحیح گروهی",exact:true}).click();await page.getByRole("status").filter({hasText:"ارزیابی در پنجره"}).waitFor();assert.ok(await page.getByRole("button",{name:"اعمال بازتصحیح گروهی",exact:true}).isDisabled());
 for(const width of [1440,1024,390,320]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 const pending=await json(await page.request.post(regradeAPI+"/preview",{data:{requestId:randomUUID(),expectedKeyVersion:1,reason:"پیش‌نمایش برای مرور رابط",changes:[{questionId:questions[0].id,key:{correct:["b"]}}]}}));
 await fs.writeFile(dir+"/result.json",JSON.stringify({exam:draft.id,preview:pending.id,applied:created.id,before:760,after:160,errors},null,2));assert.deepEqual(errors,[]);
 const cookies=await context.cookies();await context.addCookies(cookies.map(c=>({...c,expires:Math.floor(Date.now()/1000)+3600})));
 }finally{await learner.close();await context.close();}
});
