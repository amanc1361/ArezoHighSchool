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
  "پیش‌نویس جلسه و بررسی موانع در محیط مستقل",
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
        sessionMinutes: [60],
        spaceKindId: kind.id,
        spaceId: space.id,
        instructors: [{ id: instructor.id }],
        equipment: [],
        active: true,
      });
      const privateNote = "PRIVATE_GUARDIAN_NOTE_" + suffix;
      const create = await page.request.post(api + "/enrollment", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          value: {
            yearId: year.id,
            username: "sara",
            trackId: track.id,
            gradeId: grade.id,
            startsOn: startsOn,
            endsOn: endsOn,
            note: privateNote,
          },
        },
      });
      assert.equal(create.status(), 200, await create.text());
      let profile = await create.json();
      let r = await page.request.post(
        api + "/enrollment/" + profile.id + "/classes",
        {
          data: {
            requestId: randomUUID(),
            expectedRevision: profile.revision,
            value: {
              classId: cl.id,
              startsOn: startsOn,
              endsOn: endsOn,
            },
          },
        },
      );
      assert.equal(r.status(), 200, await r.text());
      profile = await r.json();
      r = await page.request.post(
        api + "/enrollment/" + profile.id + "/units",
        {
          data: {
            requestId: randomUUID(),
            expectedRevision: profile.revision,
            value: {
              membershipId: profile.classes[0].id,
              offeringId: offering.id,
              startsOn: startsOn,
              endsOn: endsOn,
            },
          },
        },
      );
      assert.equal(r.status(), 200, await r.text());
      await page.goto(root + "/calendar/sessions?year=" + year.id);
      await page
        .getByRole("heading", {
          name: "هنوز پیش‌نویس جلسه‌ای ثبت نشده است",
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("link", { name: "+ پیش‌نویس جلسه", exact: true })
        .click();
      const editor = page.getByRole("form", {
        name: "پیش‌نویس جلسه",
        exact: true,
      });
      async function select(label: string, title: string) {
        await editor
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
      await select("ارائهٔ درس جلسه", offering.title);
      await select("افزودن دبیر جلسه", "رؤیا احمدی");
      await editor
        .getByLabel("تاریخ جلسه", { exact: true })
        .fill(persian(referenceDate));
      await page
        .getByRole("button", { name: "بررسی دوبارهٔ موانع", exact: true })
        .click();
      await page
        .getByText("مانعی در بررسی فعلی یافت نشد", { exact: true })
        .waitFor();
      await mkdir("/tmp/arezo-sessions", { recursive: true });
      await page.screenshot({
        path: "/tmp/arezo-sessions/editor-desktop.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 390, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.screenshot({
        path: "/tmp/arezo-sessions/editor-mobile.png",
        fullPage: true,
      });
      await editor.getByLabel("ساعت آغاز جلسه", { exact: true }).fill("09:00");
      await editor.getByLabel("ساعت پایان جلسه", { exact: true }).fill("10:00");
      await page
        .getByText(
          "اطلاعات فرم تغییر کرده است؛ نتیجهٔ قبلی معتبر نیست. دوباره بررسی کنید.",
          { exact: true },
        )
        .waitFor();
      await editor
        .getByLabel("دلیل ثبت یا تغییر جلسه", { exact: true })
        .fill("جلسهٔ اول با بررسی منابع");
      await editor
        .getByRole("button", { name: "ذخیرهٔ پیش‌نویس", exact: true })
        .click();
      await page.waitForURL(/\/calendar\/sessions\/[0-9a-f-]+$/);
      const id = page.url().split("/").pop()!;
      await page
        .getByRole("heading", { name: "پروندهٔ پیش‌نویس جلسه", exact: true })
        .waitFor();
      await page
        .getByText("جلسهٔ اول با بررسی منابع", { exact: true })
        .waitFor();
      const detailResponse = await page.request.get(
        api + "/session-drafts/" + id,
      );
      assert.equal(detailResponse.status(), 200);
      const detail = await detailResponse.json();
      assert.equal(detail.draft.startMinute, 540);
      assert.equal(detail.draft.instructorIds[0], instructor.id);
      assert.equal(detail.report.feasible, true);
      assert.ok(!JSON.stringify(detail.report).includes(privateNote));
      const duplicate = await page.request.post(api + "/session-drafts", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          reason: "پیشنهاد جایگزین برای بررسی تداخل",
          value: {
            yearId: year.id,
            offeringId: offering.id,
            spaceId: space.id,
            date: referenceDate,
            startMinute: 540,
            endMinute: 600,
            lessonKind: "theory",
            instructorIds: [instructor.id],
            note: "",
            enabled: true,
          },
        },
      });
      assert.equal(duplicate.status(), 200, await duplicate.text());
      const second = await duplicate.json();
      assert.equal(second.report.feasible, false);
      assert.ok(
        second.report.blockers.some(
          (issue: { code: string }) => issue.code === "overlap.student",
        ),
      );
      await page
        .getByRole("button", { name: "بررسی دوبارهٔ موانع", exact: true })
        .click();
      await page
        .getByText("فضا با پیش‌نویس «" + offering.title + "» هم‌زمان است.", {
          exact: true,
        })
        .waitFor();
      const studentPage = await browser.newPage({ baseURL });
      await login(studentPage, "sara");
      assert.equal(
        (await studentPage.request.get(api + "/session-drafts/" + id)).status(),
        403,
      );
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({
        path: "/tmp/arezo-sessions/conflicts-desktop.png",
        fullPage: true,
      });
      await page.goto(root + "/calendar/sessions?year=" + year.id);
      await page.getByLabel("جست‌وجوی جلسه", { exact: true }).fill("بی نتیجه");
      await page.getByRole("button", { name: "جست‌وجو", exact: true }).click();
      await page
        .getByRole("heading", {
          name: "جلسه‌ای با این جست‌وجو پیدا نشد",
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("link", { name: "پاک‌کردن جست‌وجو", exact: true })
        .click();
      const card = page
        .locator(".session-draft-card")
        .filter({ has: page.locator('a[href$="/' + second.draft.id + '"]') });
      await card.getByRole("button", { name: "حذف", exact: true }).click();
      const dialog = page.getByRole("dialog", {
        name: "حذف رکورد",
        exact: true,
      });
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await card.waitFor({ state: "hidden" });
      const url = api + "/deletions/session-drafts/" + second.draft.id;
      const preview = await (
        await page.request.get(url + "?action=restore")
      ).json();
      assert.ok(preview.allowed);
      assert.equal(
        (
          await page.request.post(url + "/restore", {
            data: { requestId: randomUUID(), token: preview.token },
          })
        ).status(),
        200,
      );
      const restored = await (
        await page.request.get(api + "/session-drafts/" + second.draft.id)
      ).json();
      assert.equal(restored.draft.enabled, false);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
