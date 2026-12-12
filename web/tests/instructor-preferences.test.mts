import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {weeklySuggestionsFixture} from './fixtures/weekly-suggestions.mts';

test('independent annual teacher preferences, conflict recovery and soft weighted proposals',{timeout:180000},async()=>{
 assert.equal(process.env.AREZO_ISOLATED_TESTS,'true');assert.equal(process.env.AREZO_TEST_WEB_URL,'http://127.0.0.1:3126');
 const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']}),page=await browser.newPage({baseURL:process.env.AREZO_TEST_WEB_URL,viewport:{width:1440,height:1000}}),errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
 const api='/api/centers/school';
 async function capture(state:string){for(const [width,label]of [[1440,'desktop'],[1024,'tablet'],[768,'narrow-tablet'],[390,'mobile'],[320,'small']] as const){await page.setViewportSize({width,height:1000});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(80);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+state+width);assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--action').trim()),'#712272');await page.screenshot({path:`../.impeccable/review/teacher-preferences-${state}-${label}.png`,fullPage:true})}}
 try{
 assert.equal((await page.request.post('/api/session',{data:{username:'manager',password:'Arezo-demo-1405',center:'school'}})).status(),204);
 const f=await weeklySuggestionsFixture(page,{extraSlots:true}),prefURL=api+'/education/instructors/roya/preferences',profileURL=api+'/education/instructors/roya?yearId='+f.year.id;
 const profileBefore=await (await page.request.get(profileURL)).json();
 await page.goto('/workspace/school/instructors/roya?year='+f.year.id);await page.getByRole('button',{name:/ترجیح زمانی$/}).click();
 const section=page.getByRole('region',{name:'ترجیح زمانی دبیر',exact:true});await section.getByText('هنوز ترجیحی ثبت نشده است',{exact:true}).waitFor();await capture('empty');
 await section.getByRole('group',{name:'روزهای ترجیح زمانی'}).getByRole('button',{name:/یکشنبه/}).click();
 await section.getByRole('button',{name:'+ افزودن بازهٔ زمانی',exact:true}).click();await section.getByRole('button',{name:'+ افزودن بازهٔ زمانی',exact:true}).click();
 await section.getByRole('button',{name:'ذخیرهٔ ترجیح زمانی',exact:true}).click();await section.getByRole('status').filter({hasText:'نباید هم‌پوشانی'}).waitFor();assert.equal(await section.getByRole('status').evaluate(el=>document.activeElement===el),true);await capture('invalid');
 await section.getByRole('button',{name:'حذف بازهٔ ترجیح یکشنبه ۲',exact:true}).click();
 await section.getByRole('button',{name:'ذخیرهٔ ترجیح زمانی',exact:true}).click();await section.getByRole('status').filter({hasText:'ترجیح زمانی ذخیره شد'}).waitFor();await capture('saved');
 let persisted=await (await page.request.get(prefURL+'?yearId='+f.year.id)).json();assert.deepEqual(persisted.ranges,[{day:1,start:480,end:600}]);assert.equal(persisted.revision,1);assert.deepEqual(await (await page.request.get(profileURL)).json(),profileBefore);
 // Concurrent editor: retain inputs on 409, then explicitly reload only this aggregate.
 const external=await page.request.put(prefURL,{data:{requestId:randomUUID(),expectedRevision:1,value:{yearId:f.year.id,ranges:[{day:1,start:480,end:540}]}}});assert.equal(external.status(),200,await external.text());
 await section.getByLabel('ترجیح یکشنبه — پایان ۱',{exact:true}).fill('11:00');await section.getByRole('button',{name:'ذخیرهٔ ترجیح زمانی',exact:true}).click();await section.getByRole('button',{name:'بازخوانی ترجیح‌های ثبت‌شده',exact:true}).waitFor();assert.equal(await section.getByLabel('ترجیح یکشنبه — پایان ۱',{exact:true}).inputValue(),'11:00');await capture('conflict');
 await section.getByRole('button',{name:'بازخوانی ترجیح‌های ثبت‌شده',exact:true}).click();await section.getByText('ثبت‌شده · نسخهٔ ۲',{exact:true}).waitFor();assert.equal(await section.getByLabel('ترجیح یکشنبه — پایان ۱',{exact:true}).inputValue(),'09:00');
 await section.getByRole('button',{name:'پاک‌کردن همهٔ بازه‌ها',exact:true}).click();await capture('clear-draft');await section.getByRole('button',{name:'ذخیرهٔ ترجیح زمانی',exact:true}).click();await section.getByRole('status').filter({hasText:'ترجیح زمانی ذخیره شد'}).waitFor();persisted=await (await page.request.get(prefURL+'?yearId='+f.year.id)).json();assert.deepEqual(persisted.ranges,[]);
 // Fetch failure recovery, preserving the independent profile form.
 await page.route('**/instructors/roya/preferences?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'ارتباط آزمایشی قطع است؛ دوباره تلاش کنید.'})}));
 await page.reload();await page.getByRole('button',{name:/ترجیح زمانی$/}).click();await section.getByRole('button',{name:'بازخوانی ترجیح‌های ثبت‌شده',exact:true}).waitFor();await capture('read-error');await page.unroute('**/instructors/roya/preferences?*');await section.getByRole('button',{name:'بازخوانی ترجیح‌های ثبت‌شده',exact:true}).click();await section.getByText('ثبت‌شده · نسخهٔ ۳',{exact:true}).waitFor();
 // Restore a known preference; only rank weights change, never the hard checker.
 assert.equal((await page.request.put(prefURL,{data:{requestId:randomUUID(),expectedRevision:3,value:{yearId:f.year.id,ranges:[{day:1,start:480,end:600}]}}})).status(),200);
 const path='/workspace/school/calendar/weekly/'+f.plan.record.id;
 await page.goto(path);await page.getByRole('button',{name:'پیشنهادها',exact:true}).click();
 const joint=page.getByRole('region',{name:'پیشنهادهای چندجلسه‌ای',exact:true}),form=joint.getByRole('form',{name:'تنظیم پیشنهادهای چندجلسه‌ای',exact:true});
 await form.locator('input[type=checkbox][value="'+f.entry.id+'"]').check();for(const label of ['حفظ زمان فعلی','کاهش زنگ خالی','توازن بار روزها'])await form.getByLabel(label,{exact:true}).fill('0');await form.getByLabel('ترجیح زمانی دبیران',{exact:true}).fill('10');
 const jointResponse=page.waitForResponse(r=>r.url().endsWith('/weekly-plans/replan')&&r.request().method()==='POST');await form.getByRole('button',{name:'ساخت و مقایسهٔ پیشنهادها',exact:true}).click();const jr=await jointResponse;assert.equal(jr.status(),200,await jr.text());const proposals=await jr.json();assert.equal(proposals.preferenceInstructors,1);assert.equal(proposals.items[0].metrics.preferenceMinutes,0);assert.equal(proposals.items[0].cost,0);assert.ok(proposals.items[0].entries[0].slotIds.every((id:string)=>f.pattern.slots.find((s:any)=>s.id===id).weekday===0));await capture('joint-ranked');
 // Goal ranking includes the fixed original's 60 teacher-minutes transparently.
 await page.getByRole('button',{name:'تکمیل هدف هفتگی',exact:true}).click();
 const goals=page.getByRole('region',{name:'تکمیل هدف هفتگی',exact:true}),gf=goals.getByRole('form',{name:'تنظیم پیشنهاد تکمیل هدف هفتگی',exact:true});await gf.getByRole('checkbox').check();await gf.getByLabel('کاهش زنگ خالی',{exact:true}).fill('0');await gf.getByLabel('توازن بار روزها',{exact:true}).fill('0');await gf.getByLabel('ترجیح زمانی دبیران',{exact:true}).fill('10');
 const goalResponse=page.waitForResponse(r=>r.url().endsWith('/weekly-plans/fill-goals')&&r.request().method()==='POST');await gf.getByRole('button',{name:'پیشنهاد جلسه برای کسری ساعت',exact:true}).click();const gr=await goalResponse;assert.equal(gr.status(),200,await gr.text());const additions=await gr.json();assert.equal(additions.preferenceInstructors,1);assert.ok(additions.items.length);assert.equal(additions.items[0].preferenceMinutes,60);assert.equal(additions.items[0].cost,600);await capture('goal-ranked');
 const after=await (await page.request.get(api+'/weekly-plans/'+f.plan.record.id)).json();assert.deepEqual(after.record,f.plan.record);
 const viewer=await browser.newContext({baseURL:process.env.AREZO_TEST_WEB_URL});await viewer.request.post('/api/session',{data:{username:'sara',password:'Arezo-demo-1405',center:'school'}});assert.equal((await viewer.request.put(prefURL,{data:{requestId:randomUUID(),expectedRevision:4,value:{yearId:f.year.id,ranges:[]}}})).status(),403);await viewer.close();assert.deepEqual(errors,[]);
 }catch(e){await page.screenshot({path:'/tmp/arezo-preferences-failure.png',fullPage:true}).catch(()=>{});throw e}finally{await browser.close()}
});
