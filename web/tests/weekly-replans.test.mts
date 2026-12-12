import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {chromium,type Route} from 'playwright-core';
import {weeklySuggestionsFixture} from './fixtures/weekly-suggestions.mts';

test('joint proposals: weighted tradeoffs, pinned lessons, complete assignments, cancellation and draft-only apply',{timeout:240000},async()=>{
 assert.equal(process.env.AREZO_ISOLATED_TESTS,'true');assert.equal(process.env.AREZO_TEST_WEB_URL,'http://127.0.0.1:3124');
 const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']}),page=await browser.newPage({baseURL:process.env.AREZO_TEST_WEB_URL,viewport:{width:1440,height:1000}}),errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(20000);
 const api='/api/centers/school',endpoint='**/weekly-plans/replan';
 async function capture(state:string){for(const [width,label]of [[1440,'desktop'],[1024,'tablet'],[768,'narrow-tablet'],[390,'mobile'],[320,'small']] as const){await page.setViewportSize({width,height:1000});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(100);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+state+width);assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--action').trim()),'#712272');await page.screenshot({path:`../.impeccable/review/joint-proposals-${state}-${label}.png`,fullPage:true})}}
 try{
 assert.equal((await page.request.post('/api/session',{data:{username:'manager',password:'Arezo-demo-1405',center:'school'}})).status(),204);
 const f=await weeklySuggestionsFixture(page,{extraSlots:true}),secondSlot=f.pattern.slots.find((s:any)=>s.weekday===6&&s.startMinute===540);
 assert.ok(secondSlot);
 const entries=[f.entry,{...f.entry,id:randomUUID(),slotIds:[secondSlot.id]},{...f.entry,id:randomUUID(),slotIds:[f.mon]}],value={...f.value,entries};
 const save=await page.request.put(api+'/weekly-plans/'+f.plan.record.id,{data:{requestId:randomUUID(),expectedRevision:f.plan.record.revision,reason:'پذیرش چندجلسه‌ای مستقل',value}});
 assert.equal(save.status(),200,await save.text());
 const stored=await save.json(),id=stored.record.id,path='/workspace/school/calendar/weekly/'+id,pinned=stored.record.entries.find((e:any)=>e.id===entries[2].id);
 const history=await (await page.request.get(api+'/weekly-plans/'+id+'/history')).json();await fs.writeFile('/tmp/arezo-replans-fixture.json',JSON.stringify({id,path,year:f.year.id}));
 await page.goto(path);await page.getByRole('button',{name:'پیشنهادها',exact:true}).click();
 const form=page.getByRole('form',{name:'تنظیم پیشنهادهای چندجلسه‌ای',exact:true}),section=page.getByRole('region',{name:'پیشنهادهای چندجلسه‌ای',exact:true});
 await form.waitFor();assert.equal(await form.getByRole('checkbox').count(),3);assert.equal(await form.getByRole('button',{name:'ساخت و مقایسهٔ پیشنهادها',exact:true}).isDisabled(),true);await capture('initial');
 await form.locator('input[type=checkbox][value="'+entries[0].id+'"]').check();await form.locator('input[type=checkbox][value="'+entries[1].id+'"]').check();await capture('selection');
 async function search(){const response=page.waitForResponse(r=>r.url().endsWith('/weekly-plans/replan')&&r.request().method()==='POST');await form.getByRole('button',{name:/ساخت و مقایسهٔ پیشنهادها|تلاش مجدد برای پیشنهادها/}).click();const r=await response;assert.equal(r.status(),200,await r.text());const data=await r.json();await section.getByRole('status').waitFor();return data}
 let result=await search();assert.equal(result.items.length,3);assert.equal(result.movable,2);assert.equal(result.pinned,1);assert.ok(result.items.some((p:any)=>p.metrics.moved>0));
 for(let i=0;i<result.items.length;i++){
  const p=result.items[i];assert.equal(p.entries.length,2);assert.ok(p.entries.every((e:any)=>e.id!==pinned.id));assert.equal(p.cost,p.metrics.movedMinutes+p.metrics.gapMinutes+p.metrics.imbalanceMinutes);if(i)assert.ok(result.items[i-1].cost<=p.cost);
  const byID=new Map(p.entries.map((e:any)=>[e.id,e]));const trial={...value,entries:stored.record.entries.map((e:any)=>byID.get(e.id)||e)};
  const check=await page.request.post(api+'/weekly-plans/check',{data:{id,value:trial}});assert.equal(check.status(),200,await check.text());assert.equal((await check.json()).report.feasible,true);
 }
 await capture('comparison');
 const records=section.getByRole('list').filter({has:page.getByRole('article')});
 await records.getByText('زمان فعلی و پیشنهادی جلسه‌ها',{exact:true}).first().focus();await page.keyboard.press('Enter');await capture('details');
 await form.getByLabel('حفظ زمان فعلی',{exact:true}).fill('10');await section.getByText('انتخاب‌ها، وزن‌ها یا پیش‌نویس تغییر کرده‌اند؛ پیشنهادهای قبلی قابل اعمال نیستند. دوباره پیشنهاد بگیرید.',{exact:true}).waitFor();assert.equal(await section.getByRole('button',{name:/اعمال پیشنهاد/}).count(),0);await capture('stale');
 await form.getByLabel('کاهش زنگ خالی',{exact:true}).fill('0');await form.getByLabel('توازن بار روزها',{exact:true}).fill('0');result=await search();assert.equal(result.items[0].metrics.moved,0);assert.equal(result.items[0].cost,0);await capture('weighted');
 await form.getByLabel('حفظ زمان فعلی',{exact:true}).fill('0');assert.equal(await form.getByRole('button',{name:'ساخت و مقایسهٔ پیشنهادها',exact:true}).isDisabled(),true);await capture('zero-weights');
 for(const name of ['حفظ زمان فعلی','کاهش زنگ خالی','توازن بار روزها'])await form.getByLabel(name,{exact:true}).fill('1');
 let revision=f.instructor.revision;
 async function availability(enabled:boolean){const r=await page.request.put(api+'/education/instructors/roya',{data:{requestId:randomUUID(),expectedRevision:revision,value:{yearId:f.year.id,dailyMinutes:240,weeklyMinutes:600,courseIds:[f.courseId],availability:enabled?Array.from({length:7},(_,day)=>({day,start:480,end:720})):[{day:6,start:600,end:660}],exceptions:[]}}});assert.equal(r.status(),200,await r.text());revision=(await r.json()).revision}
 await availability(false);result=await search();assert.equal(result.items.length,0);assert.equal(result.checked,0);assert.ok(result.blockers.length>0);await capture('empty');await availability(true);
 await page.route(endpoint,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'دریافت پیشنهادها انجام نشد؛ دوباره تلاش کنید.'})}));await form.getByRole('button',{name:'ساخت و مقایسهٔ پیشنهادها',exact:true}).click();await section.getByRole('alert').waitFor();await capture('error');await page.unroute(endpoint);
 let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);let received!:()=>void;const got=new Promise<void>(resolve=>received=resolve);
 await page.route(endpoint,async(route:Route)=>{const response=await route.fetch();received();await gate;await route.fulfill({response}).catch(()=>{})});await form.getByRole('button',{name:'تلاش مجدد برای پیشنهادها',exact:true}).click();await got;await form.getByRole('progressbar').waitFor();await capture('loading');
 await form.getByLabel('حفظ زمان فعلی',{exact:true}).fill('2');release();await page.waitForTimeout(200);assert.equal(await section.getByRole('button',{name:/اعمال پیشنهاد/}).count(),0);assert.equal(await section.getByRole('alert').count(),0);await page.unroute(endpoint);
 await form.locator('input[type=checkbox][value="'+entries[2].id+'"]').check();result=await search();assert.equal(result.limited,true);assert.equal(result.checked,64);assert.ok(result.items.every((p:any)=>p.entries.length===3));await capture('limited');await form.locator('input[type=checkbox][value="'+entries[2].id+'"]').uncheck();
 await form.getByLabel('حفظ زمان فعلی',{exact:true}).fill('1');result=await search();const index=result.items.findIndex((p:any)=>p.metrics.moved>0);assert.ok(index>=0);
 await section.getByRole('button',{name:'اعمال پیشنهاد '+(index+1).toLocaleString('fa')+' در پیش‌نویس طرح',exact:true}).focus();await page.keyboard.press('Enter');await page.getByRole('button',{name:'برنامه‌ریزی',exact:true}).waitFor();await page.getByText('پیشنهاد در پیش‌نویس طرح اعمال شد؛ برای ثبت نهایی، طرح را بررسی و ذخیره کنید.',{exact:true}).waitFor();await page.waitForFunction(()=>document.activeElement?.hasAttribute('data-cell')&&!!document.activeElement.getClientRects().length);
 const request=page.waitForRequest(r=>r.url().endsWith('/weekly-plans/check')&&r.method()==='POST');await page.getByRole('button',{name:'بررسی طرح',exact:true}).click();const applied=(await request).postDataJSON().value;
 assert.equal(applied.entries.length,3);assert.deepEqual(applied.entries.find((e:any)=>e.id===pinned.id),pinned);for(const next of result.items[index].entries)assert.deepEqual(applied.entries.find((e:any)=>e.id===next.id).slotIds,next.slotIds);await capture('applied');
 const after=await (await page.request.get(api+'/weekly-plans/'+id)).json(),afterHistory=await (await page.request.get(api+'/weekly-plans/'+id+'/history')).json();assert.deepEqual(after.record,stored.record);assert.deepEqual(afterHistory,history);
 // Regression: the incumbent single-lesson search still consumes this draft.
 await page.setViewportSize({width:1440,height:1000});await page.getByRole('region',{name:'جدول برنامهٔ کلاس',exact:true}).getByRole('button',{name:/ویرایش جلسه/}).first().click();
 const single=page.getByRole('region',{name:'پیشنهاد زمان برای همین جلسه',exact:true}),singleResponse=page.waitForResponse(r=>r.url().endsWith('/suggest-times')&&r.request().method()==='POST');
 await single.getByRole('button',{name:'یافتن زمان‌های مناسب',exact:true}).click();const sr=await singleResponse;assert.equal(sr.status(),200,await sr.text());assert.ok((await sr.json()).items.length>0);await single.getByRole('status').waitFor();await page.getByRole('button',{name:'بستن انتخاب درس و دبیر',exact:true}).click();
 const sc=await browser.newContext({baseURL:process.env.AREZO_TEST_WEB_URL});assert.equal((await sc.request.post('/api/session',{data:{username:'sara',password:'Arezo-demo-1405',center:'school'}})).status(),204);const body={id,value,moveIds:entries.slice(0,2).map(e=>e.id),weights:{keepTimes:1,compactDays:1,spreadDays:1}};
 assert.equal((await sc.request.post(api+'/weekly-plans/replan',{data:body})).status(),403);assert.equal((await page.request.post('/api/centers/academy/weekly-plans/replan',{data:body})).status(),403);await sc.close();assert.deepEqual(errors,[]);
 }catch(e){await page.screenshot({path:'/tmp/arezo-replans-failure.png'}).catch(()=>{});await fs.writeFile('/tmp/arezo-replans-failure.html',await page.content()).catch(()=>{});throw e}finally{await browser.close()}
});
