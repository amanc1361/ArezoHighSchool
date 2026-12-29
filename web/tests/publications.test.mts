import { changesAcceptance } from "./fixtures/session-changes.mts";
import { attendanceAcceptance } from "./fixtures/attendance.mts";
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

test("انتشار اتمیک و تقویم شخصی و لغو آینده", { timeout: 180000 }, async () => {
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
    const startsOn = referenceDate,
      endsOn =
        String(Number(referenceDate.slice(0, 4)) + 1) + referenceDate.slice(4);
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
    r = await page.request.post(api + "/enrollment/" + profile.id + "/units", {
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
    });
    assert.equal(r.status(), 200, await r.text());
    const target = new Date(referenceDate + "T12:00:00Z");
    target.setUTCDate(target.getUTCDate() + 1);
    while (target.getUTCDay() !== 6) target.setUTCDate(target.getUTCDate() + 1);
    const date = target.toISOString().slice(0, 10),
      shift = randomUUID(),
      slot = randomUUID();
    let res = await page.request.post(api + "/bell-patterns", {
      data: {
        requestId: randomUUID(),
        expectedRevision: 0,
        reason: "پیش‌نیاز انتشار",
        value: {
          yearId: year.id,
          periodId: year.periods[0].id,
          title: "زنگ انتشار " + suffix,
          startsOn,
          endsOn,
          active: true,
          shifts: [{ id: shift, title: "صبح" }],
          slots: [
            {
              id: slot,
              shiftId: shift,
              weekday: 6,
              title: "اول",
              kind: "teaching",
              startMinute: 480,
              endMinute: 540,
            },
          ],
        },
      },
    });
    assert.equal(res.status(), 200, await res.text());
    const pattern = await res.json();
    const value = {
      yearId: year.id,
      patternId: pattern.id,
      title: "برنامهٔ قطعی " + suffix,
      classIds: [cl.id],
      entries: [
        {
          id: randomUUID(),
          classId: cl.id,
          offeringId: offering.id,
          spaceId: space.id,
          slotIds: [slot],
          instructorIds: [instructor.id],
          lessonKind: "theory",
          note: "",
        },
      ],
      goals: [{ offeringId: offering.id, minutes: 60 }],
      active: true,
    };
    res = await page.request.post(api + "/weekly-plans", {
      data: {
        requestId: randomUUID(),
        expectedRevision: 0,
        reason: "ثبت طرح",
        value,
      },
    });
    assert.equal(res.status(), 200, await res.text());
    const plan = (await res.json()).record;
    await page.goto(root + "/calendar/weekly/" + plan.id);
    const form = page.getByRole("form", {
      name: "بررسی نهایی انتشار",
      exact: true,
    });
    await form
      .getByLabel("آغاز بازهٔ انتشار", { exact: true })
      .fill(persian(date));
    await form
      .getByLabel("پایان بازهٔ انتشار", { exact: true })
      .fill(persian(date));
    await form
      .getByRole("button", { name: "بررسی نهایی همهٔ جلسات", exact: true })
      .click();
    const section = page.locator(".publication-publish");
    await section
      .getByText("در بررسی نهایی فعلی مانعی یافت نشد.", { exact: false })
      .waitFor();
    await section
      .getByLabel("دلیل انتشار", { exact: true })
      .fill("انتشار برنامهٔ مدرسه برای هفته");
    await section.getByRole("checkbox").check();
    await mkdir("/tmp/arezo-publications", { recursive: true });
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: "/tmp/arezo-publications/prepare-desktop.png",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await section.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({
      path: "/tmp/arezo-publications/prepare-mobile.png",
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await section
      .getByRole("button", { name: "رزرو و انتشار قطعی", exact: true })
      .click();
    await page.waitForURL(/\/calendar\/publications\/[0-9a-f-]+$/);
    const pubId = page.url().split("/").pop()!;
    await page.locator(".published-session").waitFor();
    if (process.env.AREZO_TEST_ATTENDANCE === "true")
      await attendanceAcceptance(page, pubId);
    await page
      .getByRole("link", { name: "چاپ برنامهٔ کلاس، دبیر، دانش‌آموز یا مدرسه ←" })
      .click();
    await page.locator(".sched-grid .sched-session").first().waitFor();
    const rowCount = await page.locator(".sched-grid .sched-session").count();
    assert.ok(rowCount > 0);
    await page.getByLabel("نوع برنامه", { exact: true }).selectOption("class");
    await page.getByLabel("کلاس", { exact: true }).selectOption({ index: 1 });
    assert.equal(await page.locator(".sched-grid .sched-session").count(), rowCount);
    await page
      .getByLabel("نوع برنامه", { exact: true })
      .selectOption("teacher");
    await page.getByLabel("دبیر", { exact: true }).selectOption({ index: 1 });
    assert.equal(await page.locator(".sched-grid .sched-session").count(), rowCount);
    await page
      .getByLabel("نوع برنامه", { exact: true })
      .selectOption("student");
    await page.getByLabel("دانش‌آموز", { exact: true }).selectOption({ index: 1 });
    assert.equal(await page.locator(".sched-grid .sched-session").count(), rowCount);
    await page.screenshot({
      path: "/tmp/arezo-publications/print-desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await page.screenshot({
      path: "/tmp/arezo-publications/print-mobile.png",
      fullPage: true,
    });
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.locator(".workspace-sidebar").isVisible(), false);
    await page.pdf({
      path: "/tmp/arezo-publications/schedule.pdf",
      preferCSSPageSize: true,
    });
    await page.emulateMedia({ media: "screen" });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(root + "/calendar/publications/" + pubId);
    if (process.env.AREZO_TEST_CHANGES === "true")
      await changesAcceptance(page, pubId);
    const student = await browser.newPage({ baseURL });
    await login(student, "sara");
    await student.goto(root + "/calendar/agenda");
    const agendaForm = student.getByRole("form", {
      name: "بازهٔ برنامهٔ منتشرشدهٔ من",
      exact: true,
    });
    await student
      .locator(".publication-agenda")
      .getByText(/جلسه در بازه/)
      .waitFor();
    await agendaForm
      .getByLabel("از تاریخ برنامهٔ من", { exact: true })
      .fill(persian(date));
    await agendaForm
      .getByLabel("تا تاریخ برنامهٔ من", { exact: true })
      .fill(persian(date));
    await agendaForm
      .getByRole("button", { name: "نمایش برنامهٔ من", exact: true })
      .click();
    await student
      .locator(".published-session")
      .filter({ hasText: offering.title })
      .first()
      .waitFor();
    assert.equal(
      (
        await student.request.get(api + "/calendar-publications/" + pubId)
      ).status(),
      403,
    );
    const teacher = await browser.newPage({ baseURL });
    await login(teacher, "roya");
    const teacherAgenda = await teacher.request.get(
      api + "/calendar-agenda?startsOn=" + date + "&endsOn=" + date,
    );
    assert.equal(teacherAgenda.status(), 200);
    assert.equal(
      (await teacherAgenda.json()).items.some(
        (x: any) => x.publicationId === pubId,
      ),
      true,
    );
    await teacher.close();
    const blocked = await page.request.put(
      api + "/education/spaces/" + space.id,
      {
        data: {
          requestId: randomUUID(),
          expectedRevision: space.revision,
          value: { ...space, capacity: 19 },
        },
      },
    );
    assert.ok(blocked.status() >= 400);
    const withdraw = page.locator(".publication-withdraw");
    await withdraw
      .getByRole("button", { name: "بررسی لغو جلسات آینده", exact: true })
      .click();
    await withdraw
      .getByLabel("دلیل لغو", { exact: true })
      .fill("نیاز به اصلاح برنامهٔ آینده");
    await withdraw.getByRole("checkbox").check();
    await withdraw
      .getByRole("button", { name: "لغو قطعی جلسات آینده", exact: true })
      .click();
    await page.getByText("جلسات آینده لغو شده‌اند", { exact: true }).waitFor();
    await page.locator(".published-session.is-cancelled").waitFor();
    await student.reload();
    await student
      .locator(".publication-agenda")
      .getByText(/جلسه در بازه/)
      .waitFor();
    await student
      .locator(".published-session.is-cancelled")
      .filter({ hasText: offering.title })
      .first()
      .waitFor();
    await student.close();
    assert.deepEqual(errors, []);
  } catch (error) {
    await mkdir("/tmp/arezo-publications", { recursive: true });
    await page.screenshot({
      path: "/tmp/arezo-publications/failure.png",
      fullPage: true,
    });
    console.log(
      "Failure page",
      page.url(),
      await page.locator("body").innerText(),
    );
    throw error;
  } finally {
    await browser.close();
  }
});
