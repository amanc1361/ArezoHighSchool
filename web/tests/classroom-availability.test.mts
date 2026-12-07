import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
async function login(page: Page, user: string) {
  await page.goto("/login/school");
  await page.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await page.waitForURL("**/workspace/school");
}
test("میزکار دبیر و هنرجو بدون ساخت داده", async () => {
  const baseURL = process.env.AREZO_TEST_WEB_URL;
  assert.ok(baseURL);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
  });
  try {
    for (const user of ["manager", "roya", "sara"]) {
      const page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      await login(page, user);
      await page.goto("/workspace/school/classroom");
      await page
        .getByLabel("جست‌وجوی درس، کلاس یا سال", { exact: true })
        .waitFor();
      await page.getByText(/ارائهٔ درس در محدودهٔ دسترسی شما/).waitFor();
      assert.equal(
        (await page.request.get("/api/centers/school/classroom")).status(),
        200,
      );
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
