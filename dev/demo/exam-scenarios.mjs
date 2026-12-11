// Synthetic-only demonstration. Scores are calculated by real attempt/marking APIs.
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { request, chromium } from '../../web/node_modules/playwright-core/index.mjs';
const current=process.env.AREZO_EXAM_DEMO==='current-local-synthetic-only';
assert.ok(current || process.env.AREZO_EXAM_DEMO==='arezo_exam_demo_20261211','Explicit synthetic target guard required');
const db=current?'arezo':'arezo_exam_demo_20261211',base=current?'http://127.0.0.1:3000':'http://127.0.0.1:3117';
const container=current?'arezohighschool-db-1':'arezo-builder-acceptance-db',dbUser=current?'arezo':'postgres';
const dir = current?'/tmp/arezo-exam-demo-current':'/tmp/arezo-exam-demo';await fs.mkdir(dir,{recursive:true});
const manifestPath=dir+'/manifest.json';
try { await fs.access(manifestPath);throw new Error('Scenario already exists; use manifest links instead of duplicating it'); } catch(e){if(e.code!=='ENOENT')throw e;}
function sql(input){return execFileSync('docker',['exec','-i',container,'psql','-U',dbUser,'-d',db,'-v','ON_ERROR_STOP=1','-At'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']})}
assert.equal(sql('SELECT current_database()').trim(),db);
const existing=Number(sql("SELECT count(*) FROM accounts WHERE username LIKE 'exam.demo.%'").trim());assert.ok(existing===0||existing===40,'Unexpected synthetic accounts');
if(existing)assert.equal(sql("SELECT count(*) FROM accounts a JOIN memberships m ON m.account_id=a.id AND m.center='school' WHERE a.username ~ '^exam[.]demo[.][0-9]{2}$' AND a.display_name LIKE 'هنرجوی ساختگی %' AND m.role='student' AND m.active AND m.deleted_at IS NULL").trim(),'40');
sql(`BEGIN; INSERT INTO accounts(username,display_name,password_hash) SELECT 'exam.demo.'||lpad(n::text,2,'0'),'هنرجوی ساختگی '||n,h FROM generate_series(1,40) n CROSS JOIN (SELECT crypt('Arezo-demo-1405',gen_salt('bf',10)) h) p ON CONFLICT DO NOTHING;
INSERT INTO memberships(account_id,center,role) SELECT id,'school','student' FROM accounts WHERE username LIKE 'exam.demo.%' ON CONFLICT DO NOTHING;
INSERT INTO center_policies(center) VALUES('school') ON CONFLICT DO NOTHING;COMMIT;`);
if(!current)sql("INSERT INTO center_policies(center) VALUES('school') ON CONFLICT DO NOTHING;UPDATE centers SET candidate_groups_enabled=true WHERE slug='school';");
const root='/api/centers/school';
async function checked(res){if(!res.ok())throw Error(res.status()+' '+await res.text());return res.status()===204?null:res.json()}
async function session(username){const c=await request.newContext({baseURL:base});await checked(await c.post('/api/session',{data:{username,password:'Arezo-demo-1405',center:'school'}}));return c}
const manager=await session('manager'),users=Array.from({length:40},(_,i)=>'exam.demo.'+String(i+1).padStart(2,'0'));
const groups=['گروه آزمایشی آفتاب','گروه آزمایشی سپهر','گروه آزمایشی باران'].map((title,g)=>({id:randomUUID(),title,members:users.filter((_,i)=>i%3===g),features:['exam.participate']}));
// Three learners deliberately overlap; membership is captured by actual Start.
groups[1].members.push(users[0],users[3],users[6]);
if(current){
 // Do not enable group-policy gating or change any existing student's access.
 const quote=v=>"'"+v.replaceAll("'","''")+"'";
 const statements=['BEGIN'];
 for(const g of groups){statements.push(`INSERT INTO candidate_groups(center,id,title) VALUES('school',${quote(g.id)},${quote(g.title)})`);for(const user of g.members){assert.match(user,/^exam\.demo\.\d{2}$/);statements.push(`INSERT INTO candidate_group_members(center,group_id,account_id) SELECT 'school',${quote(g.id)},id FROM accounts WHERE username=${quote(user)}`)}}
 statements.push('COMMIT');sql(statements.join(';')+';');
}else{
 const policy=await checked(await manager.get(root+'/group-policy'));
 await checked(await manager.put(root+'/group-policy',{data:{...policy,enabled:['exam.participate'],groups,individuals:[]}}));
}
async function catalog(kind,title,parentId='',trackId=''){return checked(await manager.post(root+'/education/catalog',{data:{requestId:randomUUID(),expectedRevision:0,value:{id:'',revision:0,kind,title,code:'exam-demo-'+randomUUID(),parentId,trackId,active:true}}}))}
const track=await catalog('track','رشتهٔ نمایشی هنر'),course=await catalog('course','مبانی هنر — آزمایشی','',track.id),topic=await catalog('topic','رنگ، ترکیب‌بندی و مشاهده',course.id);
const bank=[
 ['کدام مورد از رنگ‌های اصلی در نقاشی با رنگ‌دانه است؟',['سبز','قرمز','بنفش','نارنجی'],1],
 ['ترکیب آبی و زرد در رنگ‌دانه معمولاً چه رنگی می‌سازد؟',['سبز','قرمز','بنفش','قهوه‌ای'],0],
 ['کدام جفت در چرخهٔ رایج رنگ، مکمل یکدیگرند؟',['قرمز و نارنجی','آبی و سبز','زرد و بنفش','بنفش و آبی'],2],
 ['تکرار منظم عناصر بصری بیشتر کدام ویژگی را ایجاد می‌کند؟',['شفافیت','پرسپکتیو','کنتراست','ریتم'],3],
 ['برای نشان‌دادن حجم روی سطح دوبعدی، کدام روش مناسب‌تر است؟',['حذف سایه‌ها','تغییر تیرگی و روشنی','یکسان‌کردن همهٔ رنگ‌ها','حذف زمینه'],1],
 ['در پرسپکتیو خطی، خطوط موازیِ دورشونده به چه نقطه‌ای میل می‌کنند؟',['نقطهٔ گریز','مرکز رنگ','نقطهٔ تقارن','مرکز بافت'],0],
 ['کدام رنگ معمولاً در دستهٔ رنگ‌های گرم قرار می‌گیرد؟',['آبی','فیروزه‌ای','نارنجی','آبی مایل به بنفش'],2],
 ['تفاوت محسوس میان تیرگی و روشنی چه نام دارد؟',['تناسب','تقارن','ریتم','کنتراست'],3],
 ['کدام مورد نمونه‌ای از بافت بصری است؟',['وزن کاغذ','نمایش زبری سنگ در نقاشی','دمای رنگ','اندازهٔ قاب'],1],
 ['در طراحی از مشاهده، مقایسهٔ نسبت طول‌ها به چه چیزی کمک می‌کند؟',['دقت تناسبات','تغییر جنس کاغذ','افزایش دمای رنگ','حذف نور'],0],
];
const questions=[];
for(const [prompt,options,correct] of bank){questions.push(await checked(await manager.post(root+'/questions',{data:{requestId:randomUUID(),expectedVersion:0,content:{kind:'single_choice',formatVersion:1,body:{options:options.map((text,i)=>({id:'abcd'[i],text})),fixedOrder:false},prompt,choices:[],imageId:'',alt:'',courseId:course.id,topicId:topic.id,subject:'',topic:'',skill:'مجموعهٔ ساختگی تحلیل آزمون',source:'دادهٔ نمایشی؛ ارزیابی واقعی هنرجو نیست',difficulty:'medium',points100:200,fixedOptions:false},structuredKey:{correct:['abcd'[correct]]}}})))}
function local(offset){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Date.now()+offset));const v=k=>p.find(x=>x.type===k).value;return `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}`}
let seed=14051211;function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const abilities=users.map(()=>random());
const configs=[['عملکرد بالا',.86,40],['عملکرد متوسط',.62,40],['آزمون دشوار',.34,40],['تفاوت گروه‌ها',.58,40],['نمونهٔ کم',.65,8]];
const manifest={scenario:'five-synthetic-exams-v1',database:db,url:base,synthetic:true,students:40,usernames:users,questionIds:questions.map(q=>q.id),groups:groups.map(g=>({id:g.id,title:g.title,members:g.members.length})),exams:[],seed:14051211};
await fs.writeFile(manifestPath,JSON.stringify(manifest,null,2));
const sessions=[];let managerState;
try{
 for(const user of users)sessions.push(await session(user));
 for(let e=0;e<configs.length;e++){
  const [label,baseRate,count]=configs[e];
  const draft=await checked(await manager.post(root+'/exams',{data:{requestId:randomUUID(),expectedRevision:0,content:{title:`آزمایشی ${e+1} — ${label}`,instructions:'این آزمون و تمام هنرجویان و پاسخ‌های آن ساختگی‌اند و فقط برای بررسی تحلیل سامانه ساخته شده‌اند.',opensLocal:local(-3600000),closesLocal:local(7*86400000),minutes:120,groups:[],users:users.slice(0,count),questions:questions.map(q=>({id:q.id,version:1})),rules:{attempts:1,shuffleQuestions:false,shuffleOptions:false,backtracking:true,resultMode:'manual',resultLocal:'',exceptions:[]}}}}));
  await checked(await manager.post(`${root}/exams/${draft.id}/publish`,{data:{revision:draft.revision}}));
  const scores=[];
  for(let i=0;i<count;i++){
   const c=sessions[i];let a=await checked(await c.post(`${root}/participation/${draft.id}/start`,{data:{requestId:randomUUID()}}));
   for(let n=0;n<questions.length;n++){
    const p=Math.max(.07,Math.min(.97,baseRate+(abilities[i]-.5)*.65+(e===3?[.22,0,-.22][i%3]:0)+(4.5-n)*.015));
    const r=random();let selected=[];if(r>.045){const correct=bank[n][2],chosen=random()<p?correct:(correct+1+Math.floor(random()*3))%4;selected=['abcd'[chosen]]}
    a=await checked(await c.put(`${root}/attempts/${a.id}`,{data:{requestId:randomUUID(),expectedRevision:a.revision,questionId:questions[n].id,answer:{selected},nextPosition:Math.min(n+1,9)}}));
   }
   await checked(await c.post(`${root}/attempts/${a.id}/submit`,{data:{revision:a.revision}}));
  }
  // Read all marking pages, initialize through real scoring and explicitly publish.
  let queue=[],page=1;while(true){const d=await checked(await manager.get(`${root}/marking?exam=${draft.id}&page=${page}`));queue.push(...d.items);if(queue.length>=d.total)break;page++;assert.ok(page<20)}
  assert.equal(queue.length,count);
  for(const item of queue){const sheet=await checked(await manager.get(`${root}/marking/${item.id}`));const report=await checked(await manager.post(`${root}/marking/${item.id}/publish`,{data:{requestId:randomUUID(),expectedRevision:sheet.revision,reason:'انتشار نمرهٔ ساختگی برای نمایش تحلیل'}}));scores.push(report.score100/100)}
  const analysis=await checked(await manager.get(`${root}/exam-analysis/${draft.id}`)),comparison=await checked(await manager.get(`${root}/exam-analysis/${draft.id}/groups`));
  assert.equal(analysis.submitted,count);assert.equal(comparison.unknown,0);assert.equal(comparison.snapshotted,count);assert.equal(analysis.reliability.sample,count);
  if(count<30)assert.equal(analysis.reliability.status,'insufficient_sample');
  const entry={id:draft.id,title:`آزمایشی ${e+1} — ${label}`,participants:count,mean:scores.reduce((a,b)=>a+b,0)/count,min:Math.min(...scores),max:Math.max(...scores),scores,analysis:base+`/workspace/school/analysis/${draft.id}`,comparison:base+`/workspace/school/analysis/${draft.id}/groups`,reliability:analysis.reliability};
  manifest.exams.push(entry);await fs.writeFile(manifestPath,JSON.stringify(manifest,null,2));await fs.writeFile(dir+`/analysis-${e+1}.json`,JSON.stringify({analysis,comparison},null,2));console.log(JSON.stringify({exam:e+1,participants:count,mean:entry.mean,min:entry.min,max:entry.max}));
 }
 managerState=await manager.storageState();
}finally{for(const s of sessions)await s.dispose();await manager.dispose()}
// Validate that the resulting analysis is actually rendered, including mobile.
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
try{const context=await browser.newContext({baseURL:base,storageState:managerState}),page=await context.newPage();
 for(let i=0;i<manifest.exams.length;i++){const e=manifest.exams[i];await page.setViewportSize({width:1440,height:1000});await page.goto(e.analysis);await page.getByRole('heading',{name:e.title,exact:true}).waitFor();await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:dir+`/exam-${i+1}-analysis.png`,fullPage:true});await page.goto(e.comparison);await page.getByRole('heading',{name:'مقایسهٔ گروه‌ها',exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:dir+`/exam-${i+1}-groups.png`,fullPage:true})}
 await page.setViewportSize({width:390,height:844});await page.goto(manifest.exams[3].analysis);await page.screenshot({path:dir+'/analysis-mobile.png',fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.goto(manifest.exams[3].comparison);await page.screenshot({path:dir+'/groups-mobile.png',fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}finally{await browser.close()}
console.log('Demo complete: '+manifestPath);
