import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
async function login(page: Page, user = "manager") {
  await page.goto("/login/school");
  await page.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await page.waitForURL("**/workspace/school");
}
test(
  "ساعت‌بندی مدرسه: روزهای متفاوت، کپی، تداخل، نسخه و حذف/بازیابی",
  { timeout: 150000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL);
    assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
    assert.ok(!baseURL.includes(":3000"));
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN,
      }),
      page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      }),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    try {
      await login(page);
      const api = "/api/centers/school",
        root = "/workspace/school/calendar/bells",
        suffix = randomUUID().slice(0, 8),
        title = "ساعت‌بندی مدرسه " + suffix;
      const yr = await page.request.post(api + "/education/years", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          value: {
            title: "سال زنگ " + suffix,
            startsOn: "2026-09-01",
            endsOn: "2027-08-31",
            unitMinutes: 45,
            active: true,
            periods: [
              {
                id: "",
                title: "نیمسال زنگ " + suffix,
                startsOn: "2026-09-01",
                endsOn: "2027-01-31",
              },
            ],
          },
        },
      });
      assert.equal(yr.status(), 200, await yr.text());
      const year = await yr.json();
      await page.goto(root + "?year=" + year.id);
      await page
        .getByRole("link", { name: "+ تعریف ساعت‌بندی", exact: true })
        .click();
      const form = page.locator(".bell-editor");
      await form.getByLabel("عنوان الگو", { exact: true }).fill(title);
      await form.getByRole("button", { name: /^دورهٔ تحصیلی/ }).click();
      const picker = page.getByRole("region", {
        name: "انتخاب دورهٔ تحصیلی",
        exact: true,
      });
      await picker
        .getByRole("button", { name: new RegExp("^نیمسال زنگ " + suffix) })
        .click();
      await form
        .getByRole("button", { name: "+ افزودن شیفت", exact: true })
        .click();
      await form.getByLabel("عنوان شیفت", { exact: true }).fill("صبح");
      await form
        .getByRole("button", { name: "+ زنگ تدریس", exact: true })
        .click();
      let row = form.locator(".bell-slot-row").nth(0);
      await row.getByLabel("از ساعت", { exact: true }).fill("08:00");
      await row.getByLabel("تا ساعت", { exact: true }).fill("08:45");
      await form
        .getByRole("button", { name: "+ استراحت", exact: true })
        .click();
      row = form.locator(".bell-slot-row").nth(1);
      await row.getByLabel("تا ساعت", { exact: true }).fill("09:00");
      await form
        .getByRole("button", { name: "+ زنگ تدریس", exact: true })
        .click();
      row = form.locator(".bell-slot-row").nth(2);
      await row.getByLabel("تا ساعت", { exact: true }).fill("09:45");
      const copy = form.locator(".bell-copy");
      await copy.getByLabel("یکشنبه", { exact: true }).check();
      await copy.getByLabel("دوشنبه", { exact: true }).check();
      await copy
        .getByRole("button", { name: "کپی در روزهای انتخاب‌شده", exact: true })
        .click();
      await form.getByRole("button", { name: /^یکشنبه/ }).click();
      await form
        .locator(".bell-slot-row")
        .nth(2)
        .getByLabel("تا ساعت", { exact: true })
        .fill("10:00");
      await form
        .getByLabel("دلیل ثبت یا تغییر", { exact: true })
        .fill("تعریف زنگ‌ها با برنامهٔ متفاوت یکشنبه");
      await form
        .getByRole("button", { name: "ذخیرهٔ ساعت‌بندی", exact: true })
        .click();
      await page.waitForURL(/\/calendar\/bells\/[0-9a-f-]+$/);
      const id = page.url().split("/").pop()!;
      await page.getByRole("heading", { name: title, exact: true }).waitFor();
      let response = await page.request.get(api + "/bell-patterns/" + id);
      assert.equal(response.status(), 200);
      let record = await response.json();
      assert.equal(record.slots.length, 9);
      assert.equal(
        record.slots.find((s: any) => s.weekday === 0 && s.startMinute === 540)
          .endMinute,
        600,
      );
      assert.equal(record.periodTitle, "نیمسال زنگ " + suffix);
      assert.equal(record.startsOn, "2026-09-01");
      assert.equal(record.endsOn, "2027-01-31");
      // Native field labels and preview remain usable after server navigation.
      await form.getByRole("button", { name: /^شنبه/ }).click();
      await form
        .locator(".bell-slot-row")
        .nth(1)
        .getByLabel("از ساعت", { exact: true })
        .fill("08:44");
      await form
        .getByLabel("دلیل ثبت یا تغییر", { exact: true })
        .fill("بررسی هم‌پوشانی");
      await form
        .getByRole("button", { name: "ذخیرهٔ ساعت‌بندی", exact: true })
        .click();
      await page.getByRole("alert").filter({ hasText: "هم‌پوشانی" }).waitFor();
      await form
        .locator(".bell-slot-row")
        .nth(1)
        .getByLabel("از ساعت", { exact: true })
        .fill("08:45");
      // Copy onto an existing day requires an explicit confirmation; cancel keeps data.
      await form
        .locator(".bell-copy")
        .getByLabel("یکشنبه", { exact: true })
        .check();
      await form
        .getByRole("button", { name: "کپی در روزهای انتخاب‌شده", exact: true })
        .click();
      await page
        .getByRole("alert")
        .filter({ hasText: "جایگزین" })
        .getByRole("button", { name: "انصراف", exact: true })
        .click();
      await form.getByRole("button", { name: /^یکشنبه/ }).click();
      assert.equal(
        await form
          .locator(".bell-slot-row")
          .nth(2)
          .getByLabel("تا ساعت", { exact: true })
          .inputValue(),
        "10:00",
      );
      await mkdir("/tmp/arezo-bells", { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: "/tmp/arezo-bells/desktop.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: "/tmp/arezo-bells/mobile.png",
        fullPage: true,
      });
      const changed = {
        yearId: record.yearId,
        periodId: record.periodId,
        title: record.title,
        startsOn: record.startsOn,
        endsOn: record.endsOn,
        active: record.active,
        shifts: record.shifts,
        slots: record.slots,
      };
      changed.title += " اصلاح";
      response = await page.request.put(api + "/bell-patterns/" + id, {
        data: {
          requestId: randomUUID(),
          expectedRevision: record.revision,
          reason: "ویرایش هم‌زمان",
          value: changed,
        },
      });
      assert.equal(response.status(), 200);
      await form
        .getByLabel("دلیل ثبت یا تغییر", { exact: true })
        .fill("نسخهٔ قدیمی");
      await form
        .getByRole("button", { name: "ذخیرهٔ ساعت‌بندی", exact: true })
        .click();
      await page
        .getByRole("button", { name: "بازخوانی نسخهٔ جدید", exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "بازخوانی نسخهٔ جدید", exact: true })
        .click();
      await page
        .getByRole("heading", { name: changed.title, exact: true })
        .waitFor();
      const student = await browser.newPage({ baseURL });
      await login(student, "sara");
      assert.equal(
        (await student.request.get(api + "/bell-patterns/" + id)).status(),
        403,
      );
      await student.close();
      await page.goto(root + "?year=" + year.id);
      const card = page
        .locator(".bell-card")
        .filter({ hasText: changed.title });
      await card.getByRole("button", { name: "حذف", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      response = await page.request.get(
        api + "/deletions/bell-patterns/" + id + "?action=restore",
      );
      const preview = await response.json();
      assert.ok(preview.allowed);
      response = await page.request.post(
        api + "/deletions/bell-patterns/" + id + "/restore",
        { data: { requestId: randomUUID(), token: preview.token } },
      );
      assert.equal(response.status(), 200, await response.text());
      record = await (
        await page.request.get(api + "/bell-patterns/" + id)
      ).json();
      assert.equal(record.active, false);
      assert.deepEqual(errors, []);
    } catch (error) {
      await page.screenshot({
        path: "/tmp/arezo-bells/failure.png",
        fullPage: true,
      });
      throw error;
    } finally {
      await browser.close();
    }
  },
);
