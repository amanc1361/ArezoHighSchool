import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import { mkdir } from "node:fs/promises";
async function bounds(page: Page, selector: string) {
  await page.waitForFunction((selector) => {
    const element = document.querySelector(selector);
    if (!element) return false;
    const r = element.getBoundingClientRect();
    return (
      r.x >= 0 &&
      r.y >= 0 &&
      r.right <= innerWidth + 1 &&
      r.bottom <= innerHeight + 1
    );
  }, selector);
  const box = await page.locator(selector).boundingBox();
  assert.ok(
    box &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= page.viewportSize()!.width + 1 &&
      box.y + box.height <= page.viewportSize()!.height + 1,
    JSON.stringify(box),
  );
}
test(
  "کامپوننت‌های مشترک: تقویم شمسی، انتخاب‌گر و سایدبار بدون ذخیره داده",
  { timeout: 120000 },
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
      });
      page.setDefaultTimeout(15000);
      page.on("dialog", (d) => d.accept());
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      await mkdir("/tmp/arezo-ui-components", { recursive: true });
      await page
        .locator(".workspace-sidebar .workspace-nav-group > summary")
        .filter({ hasText: "آموزش و برنامه‌ریزی" })
        .click();
      await page
        .locator(".workspace-sidebar")
        .getByRole("link", { name: "ساختار آموزشی", exact: true })
        .click();
      assert.equal(
        await page
          .locator(".workspace-sidebar .workspace-link[aria-current=page]")
          .count(),
        1,
      );
      await page
        .locator(".workspace-sidebar .workspace-nav-group > summary")
        .filter({ hasText: "هنرجویان و خانواده" })
        .click();
      assert.equal(
        await page
          .locator(".workspace-sidebar .workspace-nav-group[open]")
          .count(),
        1,
      );
      await page.screenshot({
        path: "/tmp/arezo-ui-components/sidebar-desktop.png",
      });
      await page
        .getByRole("button", { name: "+ تعریف سال تحصیلی", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "تعریف سال تحصیلی",
        exact: true,
      });
      const date = modal.getByLabel("آغاز سال تحصیلی", { exact: true });
      await date.fill("۱۳۹۹/۱۲/۳۰");
      assert.equal(await date.getAttribute("aria-invalid"), "false");
      await modal
        .getByRole("button", {
          name: "بازکردن تقویم آغاز سال تحصیلی",
          exact: true,
        })
        .click();
      let calendar = page.getByRole("region", {
        name: "تقویم آغاز سال تحصیلی",
        exact: true,
      });
      await calendar.waitFor();
      await bounds(page, ".persian-calendar:popover-open");
      await calendar
        .getByRole("button", { name: "30 اسفند 1399", exact: true })
        .waitFor();
      await page.screenshot({
        path: "/tmp/arezo-ui-components/calendar-desktop.png",
      });
      await calendar
        .getByRole("button", { name: "ماه بعد", exact: true })
        .click();
      await calendar
        .getByRole("button", { name: "1 فروردین 1400", exact: true })
        .click();
      assert.equal(await date.inputValue(), "1400/01/01");
      await date.fill("۱۴۰۰/۱۲/۳۰");
      assert.equal(await date.getAttribute("aria-invalid"), "true");
      await date.fill("1405/01/01");
      await modal
        .getByRole("button", {
          name: "بازکردن تقویم آغاز سال تحصیلی",
          exact: true,
        })
        .click();
      calendar = page.getByRole("region", {
        name: "تقویم آغاز سال تحصیلی",
        exact: true,
      });
      await calendar
        .getByRole("button", { name: "انتخاب سال", exact: true })
        .click();
      await calendar.getByRole("button", { name: "۱۴۰۴", exact: true }).click();
      await calendar
        .getByRole("button", { name: "اسفند", exact: true })
        .click();
      await calendar
        .getByRole("button", { name: "29 اسفند 1404", exact: true })
        .click();
      assert.equal(await date.inputValue(), "1404/12/29");
      await page.setViewportSize({ width: 390, height: 844 });
      await modal
        .getByRole("button", {
          name: "بازکردن تقویم آغاز سال تحصیلی",
          exact: true,
        })
        .click();
      await bounds(page, ".persian-calendar:popover-open");
      await page.screenshot({
        path: "/tmp/arezo-ui-components/calendar-mobile.png",
      });
      await page.keyboard.press("Escape");
      assert.equal(
        await page.locator(".persian-calendar:popover-open").count(),
        0,
      );
      assert.equal(await modal.isVisible(), true);
      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "hidden" });
      // Stub only read responses to exercise multi-page, empty and failed lists. No record is written.
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto("/workspace/school/teaching");
      await page
        .getByRole("button", { name: "+ تعریف کلاس", exact: true })
        .click();
      const form = page.getByRole("dialog", {
        name: "تعریف کلاس",
        exact: true,
      });
      let fail = false;
      await page.route(
        "**/api/centers/school/education/catalog?**",
        async (route) => {
          const url = new URL(route.request().url());
          if (
            url.searchParams.get("kind") !== "track" ||
            url.searchParams.has("id")
          )
            return route.continue();
          if (fail)
            return route.fulfill({
              status: 503,
              json: { message: "خطای آزمایشی دریافت فهرست" },
            });
          const q = url.searchParams.get("q") || "",
            p = Number(url.searchParams.get("page") || 1),
            items =
              q === "بی‌نتیجه"
                ? []
                : Array.from({ length: p === 1 ? 20 : 1 }, (_, i) => ({
                    id: "choice-" + ((p - 1) * 20 + i),
                    title: "رشته نمونه " + ((p - 1) * 20 + i),
                    code: "T" + i,
                    active: true,
                    kind: "track",
                    revision: 1,
                    branch: "general",
                    courseType: "annual",
                    trackId: "",
                    modules: [],
                  }));
          await route.fulfill({
            json: {
              items,
              total: q === "بی‌نتیجه" ? 0 : 21,
              page: p,
              pageSize: 20,
            },
          });
        },
      );
      const picker = form.getByRole("button", { name: /^رشتهٔ کلاس/ });
      await picker.click();
      let panel = page.getByRole("region", {
        name: "انتخاب رشتهٔ کلاس",
        exact: true,
      });
      await panel
        .getByRole("button", { name: "رشته نمونه 0 T0", exact: true })
        .waitFor();
      const before = await form
        .getByLabel("نام کلاس", { exact: true })
        .boundingBox();
      await bounds(page, ".record-picker-panel:popover-open");
      await page.screenshot({
        path: "/tmp/arezo-ui-components/picker-desktop.png",
      });
      await panel
        .getByRole("button", { name: "صفحهٔ بعدی گزینه‌ها", exact: true })
        .click();
      await panel
        .getByRole("button", { name: "رشته نمونه 20 T0", exact: true })
        .click();
      assert.equal(
        await page.locator(".record-picker-panel:popover-open").count(),
        0,
      );
      const after = await form
        .getByLabel("نام کلاس", { exact: true })
        .boundingBox();
      assert.equal(before?.y, after?.y);
      await picker.click();
      panel = page.getByRole("region", {
        name: "انتخاب رشتهٔ کلاس",
        exact: true,
      });
      await panel
        .getByRole("textbox", { name: "جست‌وجوی رشتهٔ کلاس", exact: true })
        .fill("بی‌نتیجه");
      await panel.getByText("نتیجه‌ای پیدا نشد", { exact: true }).waitFor();
      await panel
        .getByRole("button", { name: "پاک‌کردن جست‌وجو", exact: true })
        .click();
      await panel
        .getByRole("button", { name: "رشته نمونه 0 T0", exact: true })
        .waitFor();
      await panel
        .getByRole("textbox", { name: "جست‌وجوی رشتهٔ کلاس", exact: true })
        .press("ArrowDown");
      await page.keyboard.press("Enter");
      assert.equal(
        await page.locator(".record-picker-panel:popover-open").count(),
        0,
      );
      fail = true;
      await picker.click();
      panel = page.getByRole("region", {
        name: "انتخاب رشتهٔ کلاس",
        exact: true,
      });
      await panel.getByText("دریافت فهرست ممکن نشد", { exact: true }).waitFor();
      fail = false;
      await panel
        .getByRole("button", { name: "تلاش دوباره", exact: true })
        .click();
      await panel
        .getByRole("button", { name: "رشته نمونه 0 T0", exact: true })
        .waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await bounds(page, ".record-picker-panel:popover-open");
      await page.screenshot({
        path: "/tmp/arezo-ui-components/picker-mobile.png",
      });
      await page.keyboard.press("Escape");
      assert.equal(await form.isVisible(), true);
      await form.getByRole("button", { name: "بستن فرم", exact: true }).click();
      await form.waitFor({ state: "hidden" });
      await page.unroute("**/api/centers/school/education/catalog?**");
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page
        .getByRole("button", { name: "+ تعریف کلاس", exact: true })
        .click();
      await form.getByRole("button", { name: /^رشتهٔ کلاس/ }).click();
      const livePanel = page.getByRole("region", {
        name: "انتخاب رشتهٔ کلاس",
        exact: true,
      });
      await livePanel
        .locator(".record-picker-options > button:not(:disabled)")
        .first()
        .waitFor();
      await livePanel
        .locator(".record-picker-options > button:not(:disabled)")
        .first()
        .click();
      await form.getByRole("button", { name: /^رشتهٔ کلاس/ }).click();
      await livePanel
        .locator(".record-picker-options > button[aria-pressed=true]")
        .waitFor();
      await page.screenshot({
        path: "/tmp/arezo-ui-components/picker-live.png",
      });
      await page.keyboard.press("Escape");
      await form.getByRole("button", { name: "بستن فرم", exact: true }).click();
      await form.waitFor({ state: "hidden" });
      await page.goto("/workspace/school/exams/new");
      const start = page.getByLabel("آغاز دسترسی — تاریخ شمسی", {
        exact: true,
      });
      await start.fill("۱۴۰۵/۰۱/۰۱");
      await page
        .getByLabel("آغاز دسترسی — ساعت", { exact: true })
        .fill("10:30");
      await page
        .getByRole("button", {
          name: "بازکردن تقویم آغاز دسترسی — تاریخ شمسی",
          exact: true,
        })
        .click();
      const examCalendar = page.getByRole("region", {
        name: "تقویم آغاز دسترسی — تاریخ شمسی",
        exact: true,
      });
      await examCalendar
        .getByRole("button", { name: "2 فروردین 1405", exact: true })
        .click();
      assert.equal(await start.inputValue(), "1405/01/02");
      assert.equal(
        await page
          .getByLabel("آغاز دسترسی — ساعت", { exact: true })
          .inputValue(),
        "10:30",
      );
      await page.setViewportSize({ width: 390, height: 844 });
      for (const title of await page
        .locator(".workspace-mobile > .workspace-link .workspace-nav-title")
        .all())
        assert.equal(await title.isVisible(), true);
      await page.locator(".workspace-mobile-sections > summary").click();
      await page
        .locator(".workspace-mobile-sections .workspace-nav-group > summary")
        .filter({ hasText: "آموزش و برنامه‌ریزی" })
        .click();
      await page.screenshot({
        path: "/tmp/arezo-ui-components/sidebar-mobile.png",
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);

test("فیلتر وضعیت آزمون در موبایل پس از بازخوانی حفظ و روی دسکتاپ پاک می‌شود", async () => {
  const baseURL = process.env.AREZO_TEST_WEB_URL;
  assert.ok(baseURL);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(10000);
    const login = await page.request.post("/api/session", {
      data: { username: "manager", password: "Arezo-demo-1405", center: "school" },
    });
    assert.equal(login.status(), 204);
    await page.goto("/workspace/school/exams");
    const sheet = page.locator(".record-filter-sheet");
    await sheet.waitFor({ state: "attached" });
    await page.locator(".record-filter-open").click();
    await sheet.getByRole("button", { name: "پیش‌نویس", exact: true }).click();
    await page.waitForURL(/listStatus=draft/);
    assert.equal(await sheet.isVisible(), false);
    await page.reload();
    await page.locator(".record-filter-open").filter({ hasText: "پیش‌نویس" }).waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    const select = page.locator(".record-list-filter select");
    await select.waitFor();
    assert.equal(await select.inputValue(), "draft");
    await page.locator(".record-list-clear").click();
    await page.waitForURL((url) => !url.searchParams.has("listStatus"));
    assert.equal(await select.inputValue(), "");
  } finally {
    await browser.close();
  }
});
