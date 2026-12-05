import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

test("ورود و عملیات موبایلی فرم مستقل دارند", async () => {
  const baseURL = process.env.AREZO_TEST_WEB_URL;
  assert.ok(baseURL);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
  });
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({
        baseURL,
        viewport: { width, height: 850 },
      });
      await page.goto("/login/school");
      for (const [label, mode] of [
        ["ثبت‌نام با موبایل", "register"],
        ["رمز را فراموش کرده‌ام", "reset"],
        ["فعال‌سازی حساب دعوت‌شده", "activate"],
      ]) {
        await page.getByRole("link", { name: label, exact: true }).click();
        await page.waitForURL((url) => url.searchParams.get("mode") === mode);
        assert.equal(await page.locator("form").count(), 1);
        assert.ok(
          await page
            .getByRole("button", { name: "دریافت کد پیامکی" })
            .isVisible(),
        );
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await page.getByRole("link", { name: "بازگشت به ورود" }).click();
        await page.getByRole("button", { name: "ورود", exact: true }).waitFor();
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
