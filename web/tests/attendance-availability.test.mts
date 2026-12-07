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
test("دسترسی دفتر جلسات بدون ساخت داده", async () => {
  const baseURL = process.env.AREZO_TEST_WEB_URL;
  assert.ok(baseURL);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
  });
  try {
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 1440, height: 1000 },
    });
    await login(page, "manager");
    await page.goto("/workspace/school/attendance");
    await page
      .getByRole("form", { name: "جست‌وجوی جلسات حضور و غیاب" })
      .waitFor();
    await page.getByText(/جلسه در محدودهٔ دسترسی شما/).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "نمایش جلسات", exact: true })
        .isEnabled(),
      true,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    assert.equal(
      (
        await page.request.get(
          "/api/centers/school/session-changes/00000000-0000-0000-0000-000000000001",
        )
      ).status(),
      404,
    );
    await page.close();
    const student = await browser.newPage({ baseURL });
    await login(student, "sara");
    assert.equal(
      (
        await student.request.get("/api/centers/school/attendance/context")
      ).status(),
      403,
    );
    assert.equal(
      (
        await student.request.get(
          "/api/centers/school/session-changes/00000000-0000-0000-0000-000000000001",
        )
      ).status(),
      403,
    );
    await student.goto("/workspace/school/attendance");
    await student
      .getByText("اختیار مشاهدهٔ دفتر جلسات را ندارید.", { exact: true })
      .waitFor();
  } finally {
    await browser.close();
  }
});
