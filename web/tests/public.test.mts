import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright-core";

test("خانه و صفحه‌های عمومی پیش از انتخاب مرکز در دسترس هستند",async()=>{
 const baseURL=process.env.AREZO_TEST_WEB_URL;assert.ok(baseURL);
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({baseURL,viewport:{width,height:900}});
 await page.goto("/");
 await page.getByText("از کارگاه تا کلاس",{exact:true}).waitFor();
 await page.getByRole("button",{name:"اثر بعدی"}).click();
 await page.getByRole("button",{name:"ریتم رنگ"}).click();
 await page.waitForURL("**/art/1");
 await page.getByRole("button",{name:"ذخیرهٔ اثر"}).click();
 await page.getByRole("link",{name:"بازگشت به نگارخانه"}).click();
 await page.getByRole("button",{name:/ذخیره‌ها/}).click();
 assert.equal(await page.locator(".artcard").count(),1);
 for(const path of ["about","programs","news","admission","contact",...Array.from({length:5},(_,i)=>"art/"+i),...Array.from({length:3},(_,i)=>"program/"+i),...Array.from({length:3},(_,i)=>"event/"+i)]){
 const response=await page.goto("/"+path);assert.equal(response?.status(),200,path);assert.ok(await page.locator("main h1").textContent(),path);
 }
 await page.goto("/");
 if(width===390)await page.getByRole("button",{name:"منو"}).click();
 await page.getByRole("navigation").getByRole("link",{name:"رشته‌ها"}).click();
 await page.waitForURL("**/programs");
 await page.getByRole("link",{name:"ورود به سامانه",exact:true}).click();
 await page.getByRole("link",{name:"ورود به هنرستان آرزو"}).waitFor();
 await page.close();
 }
 }finally{await browser.close()}
})
