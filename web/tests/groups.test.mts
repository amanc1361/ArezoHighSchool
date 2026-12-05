import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

test("مدیر آموزشگاه گروه ایجاد می‌کند و علت دسترسی هنرجو را می‌بیند", async () => {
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
    await page.goto("/login/academy");
    await page.getByLabel("نام کاربری").fill("academy-manager");
    await page.getByLabel("رمز عبور").fill("Arezo-demo-1405");
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await page.getByRole("link", { name: "گروه‌ها و دسترسی داوطلبان" }).click();
    const path = "/api/centers/academy/group-policy";
    const original = await (await page.request.get(path)).json();
    let revision = original.revision;
    try {
      await page
        .getByRole("group", { name: "امکانات فعال مرکز", exact: true })
        .getByLabel("شرکت در آزمون")
        .check();
      await page.getByRole("button", { name: "افزودن گروه" }).click();
      const title = "آزمون مرورگر " + randomUUID();
      await page.getByLabel("نام گروه").last().fill(title);
      await page
        .getByRole("group", { name: "داوطلبان گروه", exact: true })
        .last()
        .getByLabel("رؤیا احمدی")
        .check();
      await page
        .getByRole("group", { name: "امکانات گروه", exact: true })
        .last()
        .getByLabel("شرکت در آزمون")
        .check();
      await page.getByLabel("عضو مرکز").selectOption("roya");
      await page
        .getByRole("combobox", { name: "شرکت در آزمون", exact: true })
        .selectOption("inherit");
      const response = page.waitForResponse(
        (r) => r.request().method() === "PUT" && r.url().endsWith(path),
      );
      await page.getByRole("button", { name: "ثبت تنظیمات دسترسی" }).click();
      assert.equal((await response).status(), 204);
      revision++;
      await page.reload();
      await page.getByLabel("عضو مرکز").selectOption("roya");
      await page.locator("li").filter({ hasText: title }).first().waitFor();
    } finally {
      if (revision !== original.revision) {
        const restored = await page.request.put(path, {
          data: { ...original, revision },
        });
        assert.equal(restored.status(), 204);
      }
    }
  } finally {
    await browser.close();
  }
});
