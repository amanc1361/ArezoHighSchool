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

test("مخاطبان آموزشی آزمون در محیط مستقل", { timeout: 180000 }, async () => {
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
          dailyMinutes: 120,
          weeklyMinutes: 600,
          courseIds: [refs.course.id],
          availability: [{ day: 0, start: 480, end: 600 }],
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
      theoryMinutes: 60,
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
    const prompt = "پرسش مخاطب آموزشی " + suffix;
    const qr = await page.request.post(api + "/questions", {
      data: {
        requestId: randomUUID(),
        expectedVersion: 0,
        key: 0,
        content: {
          prompt,
          choices: ["گزینه یک", "گزینه دو"],
          imageId: "",
          alt: "",
          courseId: refs.course.id,
          topicId: refs.topic.id,
          subject: refs.course.title,
          topic: "",
          skill: "تحلیل",
          source: "تست مستقل",
          difficulty: "medium",
          points100: 100,
          fixedOptions: true,
        },
      },
    });
    assert.equal(qr.status(), 200, await qr.text());
    await page.goto(root + "/exams/new");
    await page
      .getByLabel("عنوان آزمون", { exact: true })
      .fill("آزمون آموزشی " + suffix);
    for (const label of ["آغاز دسترسی", "پایان دسترسی"]) {
      await page
        .getByLabel(label + " — تاریخ شمسی", { exact: true })
        .fill(persian(referenceDate));
      await page
        .getByLabel(label + " — ساعت", { exact: true })
        .fill(label === "آغاز دسترسی" ? "08:00" : "23:59");
    }
    const panel = page.locator(".audience-panel");
    await panel.getByRole("button", { name: /^سال تحصیلی مخاطبان/ }).click();
    await panel
      .getByRole("textbox", {
        name: "جست‌وجوی سال تحصیلی مخاطبان",
        exact: true,
      })
      .fill(year.title);
    await panel
      .getByRole("button", { name: new RegExp("^" + year.title) })
      .click();
    await panel.getByRole("checkbox", { name: new RegExp(cl.title) }).check();
    await panel.getByRole("button", { name: /^ارائه‌های درس/ }).click();
    await panel
      .getByRole("checkbox", { name: new RegExp(offering.title) })
      .check();
    await panel.getByRole("button", { name: /^هنرجویان مشخص/ }).click();
    await panel.getByRole("checkbox", { name: /سارا امینی/ }).check();
    const alternate = await post("years", {
      title: "سال دوم مخاطبان " + suffix,
      startsOn,
      endsOn,
      unitMinutes: 60,
      active: true,
      periods: [],
    });
    async function pickYear(title: string) {
      await panel.getByRole("button", { name: /^سال تحصیلی مخاطبان/ }).click();
      await panel
        .getByRole("textbox", {
          name: "جست‌وجوی سال تحصیلی مخاطبان",
          exact: true,
        })
        .fill(title);
      await panel
        .getByRole("button", { name: new RegExp("^" + title) })
        .click();
    }
    await pickYear(alternate.title);
    await panel.getByText(/با تغییر سال به/).waitFor();
    await panel.getByRole("button", { name: "انصراف", exact: true }).click();
    await pickYear(alternate.title);
    await panel
      .getByRole("button", {
        name: "تغییر سال و پاک‌کردن انتخاب‌های آموزشی",
        exact: true,
      })
      .click();
    await panel
      .locator(".audience-people li")
      .filter({ hasText: "سارا امینی" })
      .waitFor();
    assert.equal(
      await panel.locator(".audience-people li>div:last-child>span").count(),
      1,
    );
    await pickYear(year.title);
    await panel.getByRole("button", { name: /^کلاس‌ها/ }).click();
    await panel.getByRole("checkbox", { name: new RegExp(cl.title) }).check();
    await panel.getByRole("button", { name: /^ارائه‌های درس/ }).click();
    await panel
      .getByRole("checkbox", { name: new RegExp(offering.title) })
      .check();
    await panel.getByRole("button", { name: /^هنرجویان مشخص/ }).click();
    await panel
      .locator(".audience-people li")
      .filter({ hasText: "سارا امینی" })
      .waitFor();
    assert.equal(await panel.locator(".audience-people li").count(), 1);
    assert.equal(
      await panel.locator(".audience-people li>div:last-child>span").count(),
      3,
    );
    await mkdir("/tmp/arezo-exam-audience", { recursive: true });
    await page.screenshot({
      path: "/tmp/arezo-exam-audience/desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 900 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: "/tmp/arezo-exam-audience/mobile.png",
      fullPage: true,
    });
    await panel.getByLabel("جست‌وجوی مخاطب نهایی").fill("هیچ هنرجویی");
    await panel
      .getByText("هنرجویی با این شرایط پیدا نشد", { exact: true })
      .waitFor();
    assert.ok(
      (await panel.locator(".audience-total").textContent())?.includes("۱"),
    );
    await panel.getByLabel("جست‌وجوی مخاطب نهایی").fill("");
    await panel.locator(".audience-people li").waitFor();
    await page.getByRole("button", { name: /ادامه به انتخاب سؤال/ }).click();
    await page.getByLabel("جست‌وجوی سؤال", { exact: true }).fill(prompt);
    await page.getByRole("checkbox", { name: new RegExp(prompt) }).check();
    await page
      .getByRole("button", { name: "ذخیره و پیش‌نمایش", exact: true })
      .click();
    await page.waitForURL(/\/exams\/[0-9a-f-]+$/);
    await page.locator(".exam-audience-review > summary").click();
    await page.locator(".exam-audience-review .audience-people li").waitFor();
    await page
      .getByRole("button", { name: "انتشار آزمون", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("checkbox").check();
    await dialog
      .getByRole("button", { name: "تأیید و انتشار", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByText("منتشرشده", { exact: true }).first().waitFor();
    const studentPage = await browser.newPage({ baseURL });
    await login(studentPage, "sara");
    await studentPage.goto(root + "/exams");
    await studentPage
      .getByRole("heading", { name: "آزمون آموزشی " + suffix, exact: true })
      .waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
