import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";
function persian(value: string) {
  const parts = new Intl.DateTimeFormat("en-u-ca-persian", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value + "T12:00:00Z"));
  return ["year", "month", "day"]
    .map((k) => parts.find((p) => p.type === k)?.value)
    .join("/");
}
async function choose(page: Page, label: string, title: string) {
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: new RegExp("^" + label + " ") })
    .click();
  await dialog
    .getByRole("textbox", { name: "جست‌وجوی " + label, exact: true })
    .fill(title);
  await dialog.getByRole("button", { name: new RegExp("^" + title) }).click();
}
async function login(page: Page, user: string) {
  await page.goto("/login/school");
  await page.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await page.waitForURL("**/workspace/school");
}

test(
  "جدول هفتگی: ایجاد، تخصیص، جابه‌جایی، نسخه و حذف/بازیابی",
  { timeout: 180000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL);
    assert.equal(
      process.env.AREZO_ISOLATED_TESTS,
      "true",
      "fixture tests require isolated Compose",
    );
    assert.ok(
      !baseURL.includes(":3000"),
      "never create fixtures in user environment",
    );
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN,
      }),
      page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      }),
      created: string[] = [],
      api = "/api/centers/school",
      root = "/workspace/school",
      suffix = randomUUID().slice(0, 8),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(30000);
    try {
      await login(page, "manager");
      const referenceDate = (
        await (await page.request.get(api + "/guardians/context")).json()
      ).today;
      const startsOn = referenceDate.slice(0, 4) + "-01-01",
        endsOn = referenceDate.slice(0, 4) + "-12-31";
      async function post(path: string, value: unknown) {
        const r = await page.request.post(api + "/education/" + path, {
          data: { requestId: randomUUID(), expectedRevision: 0, value },
        });
        assert.equal(r.status(), 200, await r.text());
        return r.json();
      }
      const refs = await educationReferences(page.request),
        track = (
          await (
            await page.request.get(
              api + "/education/catalog?kind=track&id=" + refs.course.trackId,
            )
          ).json()
        ).items[0];
      const grade = await post("catalog", {
        kind: "grade",
        code: suffix,
        title: "پایه خانواده " + suffix,
        active: true,
      });
      const year = await post("years", {
        title: "سال خانواده " + suffix,
        startsOn: startsOn,
        endsOn: endsOn,
        unitMinutes: 60,
        active: true,
        periods: [
          {
            id: "",
            title: "دوره خانواده",
            startsOn: startsOn,
            endsOn: endsOn,
          },
        ],
      });
      const cl = await post("classes", {
        yearId: year.id,
        trackId: track.id,
        gradeId: grade.id,
        code: suffix,
        title: "کلاس خانواده " + suffix,
        capacity: 20,
        active: true,
      });
      const ir = await page.request.put(api + "/education/instructors/roya", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          value: {
            yearId: year.id,
            dailyMinutes: 240,
            weeklyMinutes: 600,
            courseIds: [refs.course.id],
            availability: Array.from({ length: 7 }, (_, day) => ({
              day,
              start: 480,
              end: 720,
            })),
            exceptions: [],
          },
        },
      });
      assert.equal(ir.status(), 200, await ir.text());
      const instructor = await ir.json();
      const kind = await post("resource-definitions", {
          kind: "space-type",
          code: suffix,
          title: "نوع فضای خانواده " + suffix,
          active: true,
        }),
        space = await post("spaces", {
          code: suffix,
          title: "فضای خانواده " + suffix,
          kindId: kind.id,
          capacity: 20,
          location: "",
          equipment: [],
          active: true,
        });
      const offering = await post("offerings", {
        yearId: year.id,
        periodId: year.periods[0].id,
        classId: cl.id,
        courseId: refs.course.id,
        title: "درس خانواده " + suffix,
        capacity: 20,
        theoryMinutes: 360,
        practicalMinutes: 0,
        sessionMinutes: [60, 120],
        spaceKindId: kind.id,
        spaceId: space.id,
        instructors: [{ id: instructor.id }],
        equipment: [],
        active: true,
      });
      const shiftId = randomUUID(),
        sat = randomUUID(),
        sun = randomUUID(),
        mon = randomUUID();
      const patternInput = {
        yearId: year.id,
        periodId: year.periods[0].id,
        title: "ساعت‌بندی جدول " + suffix,
        startsOn,
        endsOn,
        active: true,
        shifts: [{ id: shiftId, title: "صبح" }],
        slots: [
          {
            id: sat,
            shiftId,
            weekday: 6,
            title: "زنگ اول",
            kind: "teaching",
            startMinute: 480,
            endMinute: 540,
          },
          {
            id: sun,
            shiftId,
            weekday: 0,
            title: "زنگ اول",
            kind: "teaching",
            startMinute: 480,
            endMinute: 540,
          },
          {
            id: mon,
            shiftId,
            weekday: 1,
            title: "زنگ اول",
            kind: "teaching",
            startMinute: 480,
            endMinute: 540,
          },
        ],
      };
      const eveningShift = randomUUID();
      patternInput.shifts.push({ id: eveningShift, title: "عصر" });
      patternInput.slots.push({
        id: randomUUID(),
        shiftId: eveningShift,
        weekday: 2,
        title: "زنگ عصر",
        kind: "teaching",
        startMinute: 840,
        endMinute: 900,
      });
      let res = await page.request.post(api + "/bell-patterns", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          reason: "پیش‌نیاز جدول",
          value: patternInput,
        },
      });
      assert.equal(res.status(), 200, await res.text());
      const pattern = await res.json();
      await page.goto(root + "/calendar/weekly?year=" + year.id);
      await page
        .getByRole("link", { name: "+ طرح هفتگی جدید", exact: true })
        .click();
      const form = page.getByRole("form", {
        name: "طرح هفتگی مدرسه",
        exact: true,
      });
      await form
        .getByLabel("عنوان طرح", { exact: true })
        .fill("جدول آزمون " + suffix);
      async function pick(label: string, title: string, container: any = form) {
        await container
          .getByRole("button", { name: new RegExp("^" + label) })
          .click();
        const panel = page.getByRole("region", {
          name: "انتخاب " + label,
          exact: true,
        });
        await panel
          .getByRole("textbox", { name: "جست‌وجوی " + label, exact: true })
          .fill(title);
        await panel
          .getByRole("button", { name: new RegExp("^" + title) })
          .click();
      }
      await pick("ساعت‌بندی مدرسه", pattern.title);
      await pick("افزودن کلاس به طرح", cl.title);
      const grid = page.getByRole("region", {
        name: "جدول برنامهٔ کلاس",
        exact: true,
      });
      await grid.getByRole("button", { name: new RegExp("، شنبه،") }).click();
      let panel = page.getByRole("dialog", {
        name: "انتخاب درس و دبیر جلسه",
        exact: true,
      });
      await pick("درس این خانه", offering.title, panel);
      await pick("افزودن دبیر جلسه", "رؤیا احمدی", panel);
      await mkdir("/tmp/arezo-weekly-modal", { recursive: true });
      const beforeApplyScroll = await page.evaluate(() => window.scrollY);
      await page.screenshot({ path: "/tmp/arezo-weekly-modal/desktop.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      const geometry = await panel.evaluate((el) => {
        const box = el.getBoundingClientRect(),
          header = el.querySelector("header")!.getBoundingClientRect(),
          footer = el.querySelector("footer")!.getBoundingClientRect();
        return {
          width: box.width,
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          headerTop: header.top,
          footerBottom: footer.bottom,
          viewportWidth: innerWidth,
          viewportHeight: innerHeight,
        };
      });
      assert.ok(geometry.left >= 0 && geometry.right <= geometry.viewportWidth);
      assert.ok(
        geometry.headerTop >= 0 &&
          geometry.footerBottom <= geometry.viewportHeight,
      );
      await page.screenshot({ path: "/tmp/arezo-weekly-modal/mobile.png" });
      await page.keyboard.press("Escape");
      await panel
        .getByRole("alert")
        .filter({ hasText: "فرم بسته شود" })
        .waitFor();
      await panel.getByRole("button", { name: "انصراف", exact: true }).click();
      await panel.getByRole("button", { name: /^درس این خانه/ }).click();
      await page
        .getByRole("region", { name: "انتخاب درس این خانه", exact: true })
        .getByRole("textbox")
        .fill(offering.title);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "visible" });
      await page.setViewportSize({ width: 1440, height: 1000 });

      await panel
        .getByRole("button", { name: "اعمال در جدول", exact: true })
        .click();
      await panel.waitFor({ state: "hidden" });
      assert.ok(
        await page.evaluate(() =>
          document.activeElement?.hasAttribute("data-cell"),
        ),
      );
      await grid
        .getByRole("button", { name: new RegExp("، شنبه،.*" + offering.title) })
        .waitFor();
      await form
        .getByLabel("هدف هفتگی " + offering.title, { exact: true })
        .fill("120");
      await form
        .getByRole("button", { name: "بررسی طرح", exact: true })
        .click();
      await page
        .getByText("در بررسی هفتگی فعلی مانعی یافت نشد.", { exact: true })
        .waitFor();
      await form
        .getByLabel("دلیل ثبت یا تغییر طرح", { exact: true })
        .fill("تخصیص درس شنبه");
      await form
        .getByRole("button", { name: "ذخیرهٔ طرح هفتگی", exact: true })
        .click();
      await page.waitForURL(/\/calendar\/weekly\/[0-9a-f-]+$/);
      const id = page.url().split("/").pop()!;
      await page
        .getByRole("heading", { name: "جدول آزمون " + suffix, exact: true })
        .waitFor();
      res = await page.request.get(api + "/weekly-plans/" + id);
      assert.equal(res.status(), 200, await res.text());
      let detail = await res.json();
      assert.equal(detail.record.entries.length, 1);
      assert.equal(detail.report.feasible, true);
      assert.equal(detail.record.pattern.revision, 1);
      const occurrenceForm = page.getByRole("form", {
        name: "بازهٔ پیش‌نمایش جلسات",
        exact: true,
      });
      await occurrenceForm
        .getByRole("button", { name: "ساخت پیش‌نمایش تاریخ‌دار", exact: true })
        .click();
      await page.locator(".occurrence-card").first().waitFor();
      assert.equal(await page.locator(".occurrence-checked").count(), 1);
      const realSaturday = new Date(startsOn + "T12:00:00Z");
      while (realSaturday.getUTCDay() !== 6)
        realSaturday.setUTCDate(realSaturday.getUTCDate() + 1);
      const holiday = realSaturday.toISOString().slice(0, 10);
      let closureResponse = await page.request.post(
        api + "/calendar/blackouts",
        {
          data: {
            requestId: randomUUID(),
            expectedRevision: 0,
            value: {
              yearId: year.id,
              title: "تعطیل پیش‌نمایش " + suffix,
              scope: "center",
              resourceId: "",
              startsOn: holiday,
              endsOn: holiday,
              startMinute: 0,
              endMinute: 1440,
              reason: "پذیرش تعطیلی",
              active: true,
            },
          },
        },
      );
      assert.equal(closureResponse.status(), 200, await closureResponse.text());
      await occurrenceForm
        .getByRole("button", { name: "ساخت پیش‌نمایش تاریخ‌دار", exact: true })
        .click();
      await page.locator(".occurrence-skipped").waitFor();
      assert.equal(
        (
          await (
            await page.request.get(api + "/session-drafts?yearId=" + year.id)
          ).json()
        ).total,
        0,
      );
      await mkdir("/tmp/arezo-occurrences", { recursive: true });
      await page.locator(".weekly-occurrences").scrollIntoViewIfNeeded();
      await page.screenshot({ path: "/tmp/arezo-occurrences/desktop.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page
        .locator(".weekly-occurrences")
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.screenshot({ path: "/tmp/arezo-occurrences/mobile.png" });
      await page.setViewportSize({ width: 1440, height: 1000 });

      await grid
        .getByRole("button", { name: new RegExp("، شنبه،.*" + offering.title) })
        .click();
      await panel
        .getByRole("button", { name: "کپی به خانهٔ دیگر", exact: true })
        .click();
      await panel.waitFor({ state: "hidden" });
      await grid.getByRole("button", { name: new RegExp("، یکشنبه،") }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: "کپی جلسه" })
        .getByRole("button", { name: "تأیید تغییر", exact: true })
        .click();
      await form
        .getByRole("button", { name: "بررسی طرح", exact: true })
        .click();
      await page
        .getByText("در بررسی هفتگی فعلی مانعی یافت نشد.", { exact: true })
        .waitFor();
      const cl2 = await post("classes", {
        yearId: year.id,
        trackId: track.id,
        gradeId: grade.id,
        code: suffix + "b",
        title: "کلاس دوم " + suffix,
        capacity: 20,
        active: true,
      });
      await pick("افزودن کلاس به طرح", cl2.title);
      await form
        .getByRole("button", { name: "برنامهٔ کامل مدرسه", exact: true })
        .click();
      const full = page.getByRole("region", {
        name: "جدول کامل مدرسه",
        exact: true,
      });
      await full
        .getByRole("rowheader", { name: cl.title, exact: true })
        .waitFor();
      await full
        .getByRole("rowheader", { name: cl2.title, exact: true })
        .waitFor();
      for (const name of [
        "شنبه",
        "یکشنبه",
        "دوشنبه",
        "سه‌شنبه",
        "چهارشنبه",
        "پنجشنبه",
        "جمعه",
      ])
        await full.getByRole("columnheader", { name, exact: true }).waitFor();
      await full
        .getByRole("columnheader")
        .filter({ hasText: "14:00" })
        .waitFor();
      assert.equal(
        await form.getByLabel("روز جدول", { exact: true }).count(),
        0,
      );
      assert.equal(await form.getByLabel("شیفت", { exact: true }).count(), 0);
      await full
        .getByRole("button", { name: new RegExp("^" + cl.title + "، یکشنبه،") })
        .click();
      await panel
        .getByRole("heading", { name: "ویرایش جلسه", exact: true })
        .waitFor();
      await panel
        .getByRole("button", { name: "بستن انتخاب درس و دبیر", exact: true })
        .click();
      await panel.waitFor({ state: "hidden" });
      assert.equal(
        await full.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        true,
      );
      await mkdir("/tmp/arezo-weekly-full", { recursive: true });
      await full.scrollIntoViewIfNeeded();
      await page.screenshot({ path: "/tmp/arezo-weekly-full/desktop.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({ path: "/tmp/arezo-weekly-full/mobile.png" });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await form
        .getByRole("button", { name: "همهٔ کلاس‌ها", exact: true })
        .click();
      await page
        .getByRole("region", { name: "جدول برنامهٔ مدرسه", exact: true })
        .waitFor();
      await form
        .getByRole("button", { name: "برنامهٔ یک کلاس", exact: true })
        .click();
      await form
        .getByLabel("دلیل ثبت یا تغییر طرح", { exact: true })
        .fill("کپی جلسه به یکشنبه");
      await form
        .getByRole("button", { name: "ذخیرهٔ طرح هفتگی", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "تاریخچهٔ تغییرات طرح", exact: true })
        .waitFor();
      await page.waitForFunction(() =>
        document
          .querySelector(".weekly-class-chips")
          ?.textContent?.includes("کلاس"),
      );
      await mkdir("/tmp/arezo-weekly", { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: "/tmp/arezo-weekly/desktop.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({
        path: "/tmp/arezo-weekly/mobile.png",
        fullPage: true,
      });
      res = await page.request.get(api + "/weekly-plans/" + id);
      detail = await res.json();
      assert.equal(detail.record.entries.length, 2);
      assert.equal(detail.report.progress[0].weeklyMinutes, 120);
      // A stale editor cannot replace a newer persisted plan.
      const input = (({
        yearId,
        patternId,
        title,
        classIds,
        entries,
        goals,
        active,
      }) => ({ yearId, patternId, title, classIds, entries, goals, active }))(
        detail.record,
      );
      res = await page.request.put(api + "/weekly-plans/" + id, {
        data: {
          requestId: randomUUID(),
          expectedRevision: detail.record.revision,
          reason: "ویرایش هم‌زمان",
          value: { ...input, title: input.title + " اصلاح" },
        },
      });
      assert.equal(res.status(), 200, await res.text());
      await form
        .getByLabel("دلیل ثبت یا تغییر طرح", { exact: true })
        .fill("نسخهٔ قدیمی");
      await form
        .getByRole("button", { name: "ذخیرهٔ طرح هفتگی", exact: true })
        .click();
      await page
        .getByRole("button", { name: "بازخوانی نسخهٔ جدید", exact: true })
        .waitFor();
      const student = await browser.newPage({ baseURL });
      await login(student, "sara");
      assert.equal(
        (await student.request.get(api + "/weekly-plans/" + id)).status(),
        403,
      );
      await student.close();
      await page.goto(root + "/calendar/weekly?year=" + year.id);
      const card = page
        .locator(".weekly-plan-card")
        .filter({ hasText: input.title });
      await card.getByRole("button", { name: "حذف", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      res = await page.request.get(
        api + "/deletions/weekly-plans/" + id + "?action=restore",
      );
      const preview = await res.json();
      assert.ok(preview.allowed);
      res = await page.request.post(
        api + "/deletions/weekly-plans/" + id + "/restore",
        { data: { requestId: randomUUID(), token: preview.token } },
      );
      assert.equal(res.status(), 200, await res.text());
      detail = await (
        await page.request.get(api + "/weekly-plans/" + id)
      ).json();
      assert.equal(detail.record.active, false);
      assert.deepEqual(errors, []);
    } catch (error) {
      await mkdir("/tmp/arezo-weekly", { recursive: true });
      await page.screenshot({
        path: "/tmp/arezo-weekly/failure.png",
        fullPage: true,
      });
      console.log(
        "Failure page:",
        page.url(),
        await page.locator("body").innerText(),
      );
      throw error;
    } finally {
      await browser.close();
    }
  },
);
