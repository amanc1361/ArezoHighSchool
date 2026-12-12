import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Browser,Page} from 'playwright-core';
export async function phaseSixCapture(page:Page,state:string){
 if(process.env.AREZO_PHASE6_ACCEPTANCE!=='true')return;
 assert.equal(process.env.AREZO_ISOLATED_TESTS,'true');assert.equal(process.env.AREZO_TEST_WEB_URL,'http://127.0.0.1:3127');
 const original=page.viewportSize();
 for(const [width,label] of [[1440,'desktop'],[1024,'tablet'],[768,'narrow-tablet'],[390,'mobile'],[320,'small']] as const){
  await page.setViewportSize({width,height:1000});await page.getByRole("heading",{level:1}).first().waitFor();
  if(state==="family-revoked")await page.getByRole("button",{name:"بررسی دوبارهٔ دسترسی",exact:true}).waitFor();
  await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>scrollTo(0,0));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+state+width);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--action').trim()),'#712272');
  await page.screenshot({path:`../.impeccable/review/phase6-${state}-${label}.png`,fullPage:true});
 }
 if(original)await page.setViewportSize(original);
}
export async function classroomFamilyAcceptance(browser:Browser,manager:Page,student:Page,f:{offering:{id:string;title:string};year:{id:string};referenceDate:string},activity:string){
 assert.equal(process.env.AREZO_PHASE6_ACCEPTANCE,'true');assert.equal(process.env.AREZO_TEST_WEB_URL,'http://127.0.0.1:3127');
 const api='/api/centers/school',root=api+'/reports/family/sara',query=`?startsOn=${f.referenceDate}&endsOn=${f.referenceDate}&yearId=${f.year.id}&offeringId=${f.offering.id}`;
 const parent=await browser.newPage({baseURL:process.env.AREZO_TEST_WEB_URL,viewport:{width:1440,height:1000}}),errors:string[]=[];parent.on('pageerror',e=>errors.push(e.message));
 assert.equal((await parent.request.post('/api/session',{data:{username:'phase6.parent',password:'Arezo-demo-1405',center:'school'}})).status(),204);
 assert.equal((await parent.request.get(root+'/learning'+query)).status(),403);
 const value={guardian:'phase6.parent',student:'sara',kind:'mother',startsOn:f.referenceDate,endsOn:f.referenceDate,active:true,scopes:{attendance:false,learning:true,enrollment:false,classes:false,units:false},reason:'پذیرش یکپارچهٔ کلاس و خانواده با اختیار محدود'};
 const created=await manager.request.post(api+'/guardians/links',{data:{requestId:randomUUID(),expectedRevision:0,value}});assert.equal(created.status(),200,await created.text());let link=await created.json();
 try{
 const report=await parent.request.get(root+'/learning'+query);assert.equal(report.status(),200,await report.text());assert.equal(report.headers()['cache-control'],'private,no-store');const result=await report.json();assert.equal(result.rows.total,1);const row=result.rows.items[0];assert.equal(row.id,activity);assert.equal(row.submissionVersion,2);assert.equal(row.score,1900);assert.equal(row.maxScore,2000);assert.equal(row.reviewStatus,'scored');assert.equal(row.feedback,'ترکیب رنگی نسخهٔ دوم بهتر شده است.');assert.equal(result.summary.scored,1);
 const raw=JSON.stringify(result);for(const secret of ['PRIVATE_GUARDIAN_NOTE','نسخهٔ نخست تمرین هنرجو','نسخهٔ اصلاحی تمرین هنرجو','DRAFT_PRIVATE_FEEDBACK','fileIds','password'])assert.ok(!raw.includes(secret),'family data leaked '+secret);
 assert.equal((await parent.request.get(root+'/attendance'+query)).status(),403);assert.equal((await parent.request.get(api+'/reports/family/roya/learning'+query)).status(),403);
 assert.equal((await parent.request.get(api+'/classroom/activities/'+activity)).status(),403);
 const work=await (await student.request.get(api+'/classroom/activities/'+activity+'/work')).json();
 // Family report access does not confer access to a submitted private file.
 const files=work.submissions.items.flatMap((s:any)=>s.files);assert.ok(files.length>0);for(const file of files)assert.equal((await parent.request.get(api+'/classroom/files/'+file.id)).status(),403);
 await parent.goto('/workspace/school/family/sara/reports');await parent.getByRole('button',{name:'فعالیت‌ها و نتایج',exact:true}).click();await parent.getByRole('article').filter({hasText:f.offering.title}).getByRole('heading',{name:'تمرین طراحی میزکار',exact:true}).waitFor();await phaseSixCapture(parent,'family-result');
 // Re-enter with the same account to verify durable linkage and released grade.
 await parent.request.delete('/api/session');assert.equal((await parent.request.post('/api/session',{data:{username:'phase6.parent',password:'Arezo-demo-1405',center:'school'}})).status(),204);assert.equal((await parent.request.get(root+'/learning'+query)).status(),200);
 const revoke=await manager.request.put(api+'/guardians/links/'+link.id,{data:{requestId:randomUUID(),expectedRevision:link.revision,value:{...value,active:false,reason:'پذیرش لغو فوری دسترسی با همان نشست'}}});assert.equal(revoke.status(),200,await revoke.text());link=await revoke.json();
 for(const path of [root+'/learning'+query,root+'/export'+query+'&section=learning',api+'/family/children/sara'])assert.equal((await parent.request.get(path)).status(),403,'revoked '+path);
 for(const file of files)assert.equal((await parent.request.get(api+'/classroom/files/'+file.id)).status(),403);
 await parent.reload();await parent.getByRole('alert').waitFor();assert.equal(await parent.getByText('تمرین طراحی میزکار',{exact:true}).count(),0);await phaseSixCapture(parent,'family-revoked');assert.deepEqual(errors,[]);
 }finally{
 if(link.active)await manager.request.put(api+'/guardians/links/'+link.id,{data:{requestId:randomUUID(),expectedRevision:link.revision,value:{...value,active:false,reason:'پایان پذیرش مستقل'}}});
 await parent.close();
 }
}
