const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});try{
 const base='http://127.0.0.1:3000',p=await b.newPage({viewport:{width:1440,height:950}}),publicPage=await b.newPage();
 await p.goto(base+'/login/school');await p.getByLabel('شماره موبایل یا نام کاربری').fill('manager');await p.getByLabel('رمز عبور',{exact:true}).fill('Arezo-demo-1405');await p.getByRole('button',{name:'ورود',exact:true}).click();await p.waitForURL('**/workspace/school');
 await p.getByRole('link',{name:'محتوای سایت'}).click();await p.getByRole('heading',{name:'مدیریت محتوای سایت'}).waitFor();
 const original=await (await p.request.get(base+'/api/site/draft')).json();let revision=original.revision;
 try{
 await p.getByRole('button',{name:'متن صفحات',exact:true}).click();await p.getByLabel('جست‌وجوی متن').fill('اینجا هنر آغاز');await p.getByRole('button',{name:/اینجا هنر آغاز/}).click();
 const value='آزمون انتشار محتوای آرزو';await p.getByLabel('متن قابل نمایش').fill(value);
 let waiting=p.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/api/site/draft'));await p.getByRole('button',{name:'ذخیرهٔ پیش‌نویس',exact:true}).click();assert.equal((await waiting).status(),204);revision++;
 await publicPage.goto(base);assert.ok(!(await publicPage.locator('.identity-slogan').textContent()).includes(value));
 const preview=await b.newPage();await preview.context().addCookies(await p.context().cookies());await preview.goto(base+'/site-preview');await preview.getByText('پایان پیش‌نمایش',{exact:true}).waitFor();assert.ok((await preview.locator('.identity-slogan').textContent()).includes(value));await preview.close();
 waiting=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/site/publish'));await p.getByRole('button',{name:'انتشار در سایت'}).click();assert.equal((await waiting).status(),204);revision++;
 await publicPage.reload();assert.ok((await publicPage.locator('.identity-slogan').textContent()).includes(value));
 await p.screenshot({path:'/tmp/arezo-cms-1440.png'});await p.setViewportSize({width:390,height:900});await p.screenshot({path:'/tmp/arezo-cms-390.png',fullPage:true});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal((await publicPage.request.get(base+'/api/site/draft')).status(),403);
 console.log('PASS draft persistence, private preview, public isolation, publication, admin access, mobile overflow')
 }finally{const r=await p.request.post(base+'/api/site/publish',{data:{...original,revision}});assert.equal(r.status(),204)}
 }finally{await b.close()}})().catch(e=>{console.error(e.message);process.exit(1)})
