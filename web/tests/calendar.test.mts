import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { educationReferences } from "./fixtures/education.mts";
import { chromium } from "playwright-core";
function persian(date: string) {
  const parts = new Intl.DateTimeFormat("en-u-ca-persian", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(date + "T12:00:00Z"));
  return ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key)?.value)
    .join("/");
}
test(
  "تعطیلی و مسدودی، تاریخچه، موبایل و حذف/بازیابی",
  { timeout: 120000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL);
    assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
    assert.ok(!baseURL.includes(":3000"));
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN,
    });
    try {
      const page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      page.setDefaultTimeout(15000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      const api = "/api/centers/school",
        suffix = randomUUID().slice(0, 8),
        yearResponse = await page.request.post(api + "/education/years", {
          data: {
            requestId: randomUUID(),
            expectedRevision: 0,
            value: {
              title: "سال مسدودی " + suffix,
              startsOn: "2080-01-01",
              endsOn: "2080-12-31",
              unitMinutes: 60,
              active: true,
              periods: [],
            },
          },
        });
      assert.equal(yearResponse.status(), 200, await yearResponse.text());
      const year = await yearResponse.json();
      await page.goto("/workspace/school/calendar?year=" + year.id);
      await page
        .getByRole("heading", {
          name: "هنوز تعطیلی یا مسدودی ثبت نشده است",
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("button", { name: "+ تعریف مسدودی", exact: true })
        .click();
      let dialog = page.getByRole("dialog", {
        name: "تعریف تعطیلی و مسدودی",
        exact: true,
      });
      await dialog
        .getByLabel("عنوان مسدودی", { exact: true })
        .fill("تعطیلی پذیرش " + suffix);
      await dialog
        .getByLabel("آغاز مسدودی", { exact: true })
        .fill(persian("2080-02-01"));
      await dialog
        .getByLabel("پایان مسدودی", { exact: true })
        .fill(persian("2080-02-02"));
      await dialog
        .getByLabel("دلیل ثبت یا تغییر", { exact: true })
        .fill("تعطیلی برای سرویس سالانه");
      await mkdir("/tmp/arezo-calendar", { recursive: true });
      await page.screenshot({ path: "/tmp/arezo-calendar/create-desktop.png" });
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      let card = page
        .locator(".calendar-card")
        .filter({ hasText: "تعطیلی پذیرش " + suffix });
      await card.waitFor();
      await card.getByRole("button", { name: /تاریخچهٔ تغییرات/ }).click();
      await card.getByText("ثبت مسدودی", { exact: true }).waitFor();
      await card.getByRole("button", { name: "ویرایش", exact: true }).click();
      dialog = page.getByRole("dialog", {
        name: "ویرایش تعطیلی و مسدودی",
        exact: true,
      });
      await dialog
        .getByRole("checkbox", { name: "تمام روز مسدود باشد", exact: true })
        .uncheck();
      await dialog.getByLabel("ساعت آغاز", { exact: true }).fill("08:00");
      await dialog.getByLabel("ساعت پایان", { exact: true }).fill("10:00");
      await dialog
        .getByLabel("دلیل ثبت یا تغییر", { exact: true })
        .fill("کاهش تعطیلی به ساعت‌های تعمیر");
      await page.setViewportSize({ width: 390, height: 900 });
      const box = await dialog.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390);
      await page.screenshot({ path: "/tmp/arezo-calendar/edit-mobile.png" });
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await card.getByText("08:00 – 10:00", { exact: true }).waitFor();
      await card.getByRole("button", { name: /تاریخچهٔ تغییرات/ }).click();
      await card.getByText("پیش از تغییر", { exact: true }).waitFor();
      await card.getByText("پس از تغییر", { exact: true }).first().waitFor();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.screenshot({
        path: "/tmp/arezo-calendar/list-mobile.png",
        fullPage: true,
      });
      const list = await (
          await page.request.get(api + "/calendar/blackouts?yearId=" + year.id)
        ).json(),
        record = list.items[0];
      for (const [startMinute, endMinute, count] of [
        [600, 660, 0],
        [599, 660, 1],
      ]) {
        const r = await page.request.post(api + "/calendar/check", {
          data: {
            yearId: year.id,
            date: "2080-02-02",
            startMinute,
            endMinute,
            spaceId: "",
            instructorIds: [],
          },
        });
        assert.equal(r.status(), 200);
        assert.equal((await r.json()).length, count);
      }
      await page
        .getByLabel("جست‌وجوی مسدودی", { exact: true })
        .fill("بی نتیجه");
      await page.getByRole("button", { name: "جست‌وجو", exact: true }).click();
      await page
        .getByRole("heading", {
          name: "مسدودی مطابق فیلتر پیدا نشد",
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("link", { name: "پاک‌کردن فیلترها", exact: true })
        .click();
      card = page
        .locator(".calendar-card")
        .filter({ hasText: "تعطیلی پذیرش " + suffix });
      await card.getByRole("button", { name: "حذف", exact: true }).click();
      dialog = page.getByRole("dialog", { name: "حذف رکورد", exact: true });
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await card.waitFor({ state: "hidden" });
      const url = api + "/deletions/calendar-blackouts/" + record.id;
      const preview = await (
        await page.request.get(url + "?action=restore")
      ).json();
      assert.ok(preview.allowed);
      const restore = await page.request.post(url + "/restore", {
        data: { requestId: randomUUID(), token: preview.token },
      });
      assert.equal(restore.status(), 200);
      await page.reload();
      await page
        .locator(".calendar-card")
        .getByText("غیرفعال", { exact: true })
        .waitFor();
      const blockers = await page.request.post(api + "/calendar/check", {
        data: {
          yearId: year.id,
          date: "2080-02-02",
          startMinute: 480,
          endMinute: 600,
          spaceId: "",
          instructorIds: [],
        },
      });
      assert.equal((await blockers.json()).length, 0);
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({
        path: "/tmp/arezo-calendar/list-desktop.png",
        fullPage: true,
      });

      async function postEducation(path: string, value: unknown) {
        const r = await page.request.post(api + "/education/" + path, {
          data: { requestId: randomUUID(), expectedRevision: 0, value },
        });
        assert.equal(r.status(), 200, await r.text());
        return r.json();
      }
      const refs = await educationReferences(page.request);
      const kind = await postEducation("resource-definitions", {
        kind: "space-type",
        code: suffix,
        title: "نوع مسدودی " + suffix,
        active: true,
      });
      const room = await postEducation("spaces", {
        code: suffix,
        title: "فضای مسدودی " + suffix,
        kindId: kind.id,
        capacity: 20,
        location: "طبقه اول",
        equipment: [],
        active: true,
      });
      const instructor = await page.request.put(
        api + "/education/instructors/roya",
        {
          data: {
            requestId: randomUUID(),
            expectedRevision: 0,
            value: {
              yearId: year.id,
              dailyMinutes: 360,
              weeklyMinutes: 1080,
              courseIds: [refs.course.id],
              availability: [{ day: 0, start: 480, end: 840 }],
              exceptions: [],
            },
          },
        },
      );
      assert.equal(instructor.status(), 200, await instructor.text());
      for (const [scope, label, title] of [
        ["فضای آموزشی", "فضای مسدودشده", room.title],
        ["دبیر", "دبیر مسدودشده", "رؤیا احمدی"],
      ]) {
        await page
          .getByRole("button", { name: "+ تعریف مسدودی", exact: true })
          .click();
        dialog = page.getByRole("dialog", {
          name: "تعریف تعطیلی و مسدودی",
          exact: true,
        });
        await dialog
          .getByLabel("عنوان مسدودی", { exact: true })
          .fill("مسدودی " + scope + " " + suffix);
        await dialog.getByRole("radio", { name: scope, exact: true }).check();
        await dialog
          .getByRole("button", { name: new RegExp("^" + label) })
          .click();
        await dialog
          .getByRole("textbox", { name: "جست‌وجوی " + label, exact: true })
          .fill(title);
        await dialog
          .getByRole("button", { name: new RegExp("^" + title) })
          .click();
        await dialog
          .getByLabel("آغاز مسدودی", { exact: true })
          .fill(persian("2080-02-01"));
        await dialog
          .getByLabel("پایان مسدودی", { exact: true })
          .fill(persian("2080-02-01"));
        await dialog
          .getByLabel("دلیل ثبت یا تغییر", { exact: true })
          .fill("مسدودی منبع برای بررسی پذیرش مستقل");
        await dialog
          .getByRole("checkbox", { name: "تمام روز مسدود باشد", exact: true })
          .uncheck();
        await dialog
          .getByRole("checkbox", {
            name: "پایان در نیمه‌شب (۲۴:۰۰)",
            exact: true,
          })
          .check();
        await dialog
          .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
          .click();
        await dialog.waitFor({ state: "hidden" });
        await page
          .locator(".calendar-card")
          .filter({ hasText: "مسدودی " + scope + " " + suffix })
          .waitFor();
      }
      await page.screenshot({
        path: "/tmp/arezo-calendar/all-scopes-desktop.png",
        fullPage: true,
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
