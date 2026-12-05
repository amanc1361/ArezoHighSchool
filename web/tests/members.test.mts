import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

test("مدیر اختیار عضو را در موبایل تغییر می‌دهد و نتیجه پس از بازخوانی حفظ می‌شود", async () => {
  const baseURL = process.env.AREZO_TEST_WEB_URL;
  assert.ok(baseURL);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
  });
  try {
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 390, height: 900 },
    });
    await page.goto("/login/school");
    await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
    await page.getByLabel("رمز عبور").fill("Arezo-demo-1405");
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await page.waitForURL("**/workspace/school");
    await page.goto("/workspace/school/members");
 await page.getByLabel("جست‌وجوی کاربر").fill("سارا");
 await page.getByRole("button",{name:"جست‌وجو",exact:true}).click();
 await page.getByRole("link",{name:"مشاهده و مدیریت"}).click();
    const member = page.getByRole("form", { name: "سارا امینی" });
    await member.getByLabel("جست‌وجوی مجوز").fill("مشاهدهٔ امور مالی");
    const finance = member.getByLabel("مشاهدهٔ امور مالی");
    const initial = await finance.isChecked();
    async function setFinance(value: boolean) {
      await finance.setChecked(value);
      const response = page.waitForResponse(
        (r) =>
          r.url().endsWith("/members/sara") && r.request().method() === "PUT",
      );
      await member.getByRole("button", { name: "ثبت تغییرات" }).click();
      assert.equal((await response).status(), 204);
      await page.reload();
      await member.getByLabel("جست‌وجوی مجوز").fill("مشاهدهٔ امور مالی");
      assert.equal(await finance.isChecked(), value);
    }
    try {
      await setFinance(!initial);
    } finally {
      await setFinance(initial);
    }
  } finally {
    await browser.close();
  }
});
