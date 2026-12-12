import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from 'playwright-core';
test('18 students, three teachers: finalized workshop roster, history and search',{timeout:120000},async()=>{
 assert.equal(process.env.AREZO_ISOLATED_TESTS,'true');assert.equal(process.env.AREZO_TEST_WEB_URL,'http://127.0.0.1:3127');
 const file=process.env.AREZO_WORKSHOP_FIXTURE_FILE||'';assert.match(file,/^\/tmp\/arezo-.*\.json$/);
 const fixture=JSON.parse(await fs.readFile(file,'utf8'));assert.match(fixture.center,/^workshop-[0-9a-f-]{36}$/);assert.match(fixture.sessionId,/^[0-9a-f-]{36}$/);assert.equal(fixture.students,18);assert.equal(fixture.teachingMinutes,180);assert.equal(fixture.teacherMinutes,540);
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']}),page=await browser.newPage({baseURL:process.env.AREZO_TEST_WEB_URL,viewport:{width:1440,height:1000}}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const list=page.getByRole('list',{name:'هنرجویان جلسه',exact:true});
 async function capture(state:string){for(const [width,label]of [[1440,'desktop'],[1024,'tablet'],[768,'narrow-tablet'],[390,'mobile'],[320,'small']]as const){await page.setViewportSize({width,height:1000});await page.getByRole('heading',{name:'حضور و غیاب هنرجویان',exact:true}).waitFor();await page.waitForFunction(()=>{const button=document.querySelector('.attendance-search button');return button&&!button.hasAttribute('disabled')});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>scrollTo(0,0));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+state+width);assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--action').trim()),'#712272');await page.screenshot({path:`../.impeccable/review/workshop-${state}-${label}.png`,fullPage:true})}}
 try{
 assert.equal((await page.request.post('/api/session',{data:{username:fixture.user,password:'Arezo-demo-1405',center:fixture.center}})).status(),204);
 await page.goto(`/workspace/${fixture.center}/attendance/${fixture.sessionId}`);await page.getByRole('heading',{name:'حضور و غیاب هنرجویان',exact:true}).waitFor();assert.equal(await list.locator(':scope > li').count(),18);assert.equal(await list.getByRole('combobox').count(),0);await page.getByText('دفتر نهایی است. اصلاح فقط پس از بازگشایی مجاز انجام می‌شود.',{exact:true}).waitFor();await capture('finalized');
 await page.locator('summary').filter({hasText:'سابقهٔ دفتر'}).first().click();await capture('history');
 await page.getByRole('searchbox',{name:'جست‌وجوی هنرجو',exact:true}).fill(fixture.searchName||fixture.center+'-student-17');
 const response=page.waitForResponse(r=>r.request().method()==='GET'&&r.url().includes('/attendance/')&&r.url().includes('q='));await page.getByRole('button',{name:'جست‌وجو',exact:true}).click();const r=await response;assert.equal(r.status(),200,await r.text());const data=await r.json();assert.equal(data.students.total,1);assert.equal(data.session.students,18);assert.equal(data.session.marked,18);assert.equal(data.session.teachers.length,3);assert.equal(data.session.revision,3);await list.locator(':scope > li').first().waitFor();assert.equal(await list.locator(':scope > li').count(),1);await capture('filtered');assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
