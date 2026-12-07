import assert from "node:assert/strict";
import type { Page } from "playwright-core";
export async function changesAcceptance(page: Page, publication: string) {
  assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
  assert.ok(!process.env.AREZO_TEST_WEB_URL?.includes(":3000"));
  await page.goto("/workspace/school/calendar/publications/" + publication);
  await page
    .getByRole("link", { name: "اصلاح یا جبرانی این جلسه ←", exact: true })
    .first()
    .click();
  await page.locator(".change-form-card").waitFor();
  assert.ok(
    (
      await page
        .locator(".workspace-sidebar .workspace-link.active")
        .getAttribute("href")
    )?.endsWith("/calendar/weekly"),
  );
  const original = page.url();
  await page.getByLabel("ساعت آغاز جدید", { exact: true }).fill("09:00");
  await page
    .getByRole("button", { name: "بررسی تغییر جلسه", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "مانعی در بررسی فعلی یافت نشد", exact: true })
    .waitFor();
  await page
    .getByLabel("دلیل تغییر جلسه", { exact: true })
    .fill("جابجایی ساعت با هماهنگی مدرسه");
  await page.getByRole("checkbox").check();
  await page.screenshot({
    path: "/tmp/arezo-publications/change-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.screenshot({
    path: "/tmp/arezo-publications/change-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "ثبت قطعی جایگزینی جلسه", exact: true })
    .click();
  await page
    .getByRole("link", { name: "بازکردن جلسهٔ جدید ←", exact: true })
    .click();
  await page.locator(".change-form-card").waitFor();
  const replacement = page.url();
  assert.notEqual(original, replacement);
  await page.getByRole("radio", { name: "لغو تک‌جلسه", exact: true }).check();
  await page
    .getByRole("button", { name: "بررسی تغییر جلسه", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "مانعی در بررسی فعلی یافت نشد", exact: true })
    .waitFor();
  await page
    .getByLabel("دلیل تغییر جلسه", { exact: true })
    .fill("لغو فقط این جلسه برای تعریف جبرانی");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "ثبت قطعی لغو تک‌جلسه", exact: true })
    .click();
  await page
    .locator(".change-source-state")
    .getByText("لغوشده", { exact: true })
    .waitFor();
  await page.getByLabel("ساعت آغاز جدید", { exact: true }).fill("10:00");
  await page
    .getByRole("button", { name: "بررسی تغییر جلسه", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "مانعی در بررسی فعلی یافت نشد", exact: true })
    .waitFor();
  await page
    .getByLabel("دلیل تغییر جلسه", { exact: true })
    .fill("جبرانی جلسهٔ لغوشده با حفظ فهرست هنرجویان");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "ثبت قطعی جلسهٔ جبرانی", exact: true })
    .click();
  const href = await page
    .getByRole("link", { name: "مشاهده و چاپ نسخهٔ جدید ←", exact: true })
    .getAttribute("href");
  assert.ok(href);
  const response = await page.request.get(
    "/api/centers/school/calendar-publications/" +
      href.split("/").pop() +
      "/print",
  );
  assert.equal(response.status(), 200);
  const printed = await response.json();
  assert.equal(printed.sessions.length, 1);
  assert.equal(printed.sessions[0].changeKind, "makeup");
  assert.equal(printed.sessions[0].startMinute, 600);
  await page.goto(original);
  await page
    .getByText(
      "این جلسه قبلاً جایگزین یا جبرانی دارد. تغییر بعدی را از جلسهٔ جدید انجام دهید.",
      { exact: true },
    )
    .waitFor();
  assert.equal(await page.locator(".change-form-card").count(), 0);
  await page.goto("/workspace/school/calendar/publications/" + publication);
}
