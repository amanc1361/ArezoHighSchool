import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
test(
  "ورود و دسترسی جدول هفتگی بدون ساخت داده",
  { timeout: 60000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN,
    });
    try {
      const page = await browser.newPage({
          baseURL,
          viewport: { width: 1440, height: 1000 },
        }),
        errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      const res = await page.request.get(
        "/api/centers/school/weekly-plans/years",
      );
      assert.equal(res.status(), 200, await res.text());
      const years = await res.json();
      await page.goto("/workspace/school/calendar/weekly");
      await page
        .getByRole("heading", { name: "جدول هفتگی مدرسه", exact: true })
        .waitFor();
      if (years.items.some((y: any) => y.active)) {
        const year = years.items.find((y: any) => y.active);
        await page.goto(
          "/workspace/school/calendar/weekly/new?year=" + year.id,
        );
        await page
          .getByRole("form", { name: "طرح هفتگی مدرسه", exact: true })
          .waitFor();
        await page.getByRole("button", { name: /^ساعت‌بندی مدرسه/ }).click();
        await page
          .getByRole("region", { name: "انتخاب ساعت‌بندی مدرسه", exact: true })
          .waitFor();
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
