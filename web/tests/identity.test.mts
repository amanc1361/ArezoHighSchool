import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

test("ورود دو مرکز، نقش جاری، بازخوانی و خروج روی موبایل و دسکتاپ", async () => {
  const baseURL = process.env.AREZO_TEST_WEB_URL;
  assert.ok(baseURL, "Set AREZO_TEST_WEB_URL to a running demo site");
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
  });
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({
        baseURL,
        viewport: { width, height: 900 },
      });
      await page.goto("/");
      await page
        .getByRole("link", { name: "ورود به سامانه", exact: true })
        .click();
      await page.getByRole("link", { name: "ورود به هنرستان آرزو" }).click();
      await page.getByLabel("نام کاربری").fill("roya");
      await page.getByLabel("رمز عبور").fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.getByRole("heading", { name: "میز کار دبیر" }).waitFor();
      await page.reload();
      await page.getByRole("heading", { name: "میز کار دبیر" }).waitFor();
      await page.goto("/workspace/academy");
      await page
        .getByRole("heading", { name: "ورود به مرکز لازم است" })
        .waitFor();
      await page.getByRole("link", { name: "بازگشت به انتخاب مرکز" }).click();
      await page
        .getByRole("link", { name: "ورود به آموزشگاه کنکور هنر" })
        .click();
      await page.getByLabel("نام کاربری").fill("roya");
      await page.getByLabel("رمز عبور").fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.getByRole("heading", { name: "میز کار هنرجو" }).waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (width === 390)
        await page.locator(".workspace-mobile-account summary").click();
      await page.getByRole("button", { name: "خروج از حساب" }).click();
      await page.waitForURL(new URL("/", baseURL).href);
      await page.goto("/workspace/academy");
      await page
        .getByRole("heading", { name: "ورود به مرکز لازم است" })
        .waitFor();
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
