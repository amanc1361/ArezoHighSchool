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
  "ارتباط ولی، پرتال فرزند، تغییر اختیار و لغو دسترسی همان نشست",
  { timeout: 180000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL);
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
      const student = (
          await (
            await page.request.get(
              api + "/guardians/options?kind=students&q=sara",
            )
          ).json()
        ).items.find((i: { id: string }) => i.id === "sara"),
        guardian = (
          await (
            await page.request.get(
              api + "/guardians/options?kind=guardians&q=roya",
            )
          ).json()
        ).items.find((i: { id: string }) => i.id === "roya");
      assert.ok(student && guardian);
      await page.goto(root + "/guardians?student=sara");
      await page
        .getByRole("button", { name: "+ ارتباط جدید", exact: true })
        .click();
      let dialog = page.getByRole("dialog", {
        name: "تعریف ارتباط ولی و هنرجو",
        exact: true,
      });
      await choose(page, "حساب ولی", guardian.title);
      await dialog
        .getByRole("combobox", { name: /^نسبت با هنرجو/ })
        .selectOption("mother");
      await dialog
        .getByLabel("آغاز ارتباط و محدودهٔ سوابق", { exact: true })
        .fill(persian(startsOn));
      await dialog
        .getByLabel("پایان ارتباط و دسترسی", { exact: true })
        .fill(persian(endsOn));
      await dialog
        .getByLabel("دلیل ثبت یا تغییر ارتباط")
        .fill("ارتباط پذیرش خانواده " + suffix);
      await mkdir("/tmp/arezo-guardians", { recursive: true });
      await page.screenshot({
        path: "/tmp/arezo-guardians/create-desktop.png",
        fullPage: false,
      });
      const response = page.waitForResponse(
        (r) =>
          r.url().endsWith("/guardians/links") &&
          r.request().method() === "POST",
      );
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      const savedResponse = await response;
      assert.equal(savedResponse.status(), 200);
      const savedLinks = await (
        await page.request.get(api + "/guardians/links?q=roya")
      ).json();
      let link = savedLinks.items.find(
        (item: { guardian: string; student: string }) =>
          item.guardian === "roya" && item.student === "sara",
      );
      assert.ok(link);
      created.push(link.id);
      await dialog.waitFor({ state: "hidden" });
      await page.goto(root + "/guardians/" + link.id);
      await page
        .getByRole("heading", { name: "ارتباط ولی و هنرجو", exact: true })
        .waitFor();
      await page.screenshot({
        path: "/tmp/arezo-guardians/detail-desktop.png",
        fullPage: true,
      });
      const parent = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      parent.on("pageerror", (e) => errors.push(e.message));
      await login(parent, "roya");
      await parent
        .getByRole("link", { name: "فرزندان من", exact: true })
        .first()
        .click();
      await parent
        .getByRole("link", { name: /^مشاهدهٔ اطلاعات آموزشی/ })
        .click();
      await parent
        .locator("article")
        .filter({ hasText: year.title })
        .getByRole("link", { name: /^مشاهدهٔ سال تحصیلی/ })
        .click();
      await parent
        .getByRole("heading", { name: "پروندهٔ تحصیلی", exact: true })
        .waitFor();
      assert.equal(
        await parent
          .getByRole("heading", { name: "کلاس‌های فرزند", exact: true })
          .count(),
        0,
      );
      assert.equal(
        await parent
          .getByRole("heading", { name: "درس‌های انتخاب‌شده", exact: true })
          .count(),
        0,
      );
      const familyURL = api + "/family/children/sara/enrollments/" + profile.id;
      let family = await parent.request.get(familyURL);
      assert.equal(family.status(), 200);
      assert.ok(!(await family.text()).includes(privateNote));
      assert.equal(
        (
          await parent.request.get(api + "/guardians/links/" + link.id)
        ).status(),
        403,
      );
      assert.equal(
        (await parent.request.get(api + "/enrollment/" + profile.id)).status(),
        403,
      );
      await page
        .getByRole("button", { name: "ویرایش دسترسی", exact: true })
        .click();
      dialog = page.getByRole("dialog", {
        name: "ویرایش ارتباط و دسترسی ولی",
        exact: true,
      });
      await dialog.getByRole("checkbox", { name: /^کلاس‌ها/ }).check();
      await dialog.getByRole("checkbox", { name: /^درس‌ها/ }).check();
      await dialog
        .getByLabel("دلیل ثبت یا تغییر ارتباط")
        .fill("افزودن مشاهدهٔ کلاس و درس با تأیید مرکز");
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await parent.reload();
      await parent
        .getByRole("heading", { name: cl.title, exact: true })
        .waitFor();
      await parent
        .getByRole("heading", { name: offering.title, exact: true })
        .waitFor();
      assert.ok(!(await parent.content()).includes(privateNote));
      await parent.screenshot({
        path: "/tmp/arezo-guardians/family-desktop.png",
        fullPage: true,
      });
      await parent.setViewportSize({ width: 390, height: 844 });
      await parent.reload();
      await parent
        .getByRole("heading", { name: cl.title, exact: true })
        .waitFor();
      assert.equal(
        await parent.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await parent.screenshot({
        path: "/tmp/arezo-guardians/family-mobile.png",
        fullPage: true,
      });
      const second = await page.request.post(api + "/guardians/links", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          value: {
            guardian: "manager",
            student: "sara",
            kind: "legal",
            startsOn: startsOn,
            endsOn: endsOn,
            active: true,
            scopes: { enrollment: false, classes: false, units: true },
            reason: "ارتباط دوم برای پذیرش " + suffix,
          },
        },
      });
      assert.equal(second.status(), 200, await second.text());
      const other = await second.json();
      created.push(other.id);
      await page.setViewportSize({ width: 390, height: 844 });
      await page
        .getByRole("button", { name: "ویرایش دسترسی", exact: true })
        .click();
      dialog = page.getByRole("dialog", {
        name: "ویرایش ارتباط و دسترسی ولی",
        exact: true,
      });
      await dialog
        .getByRole("checkbox", { name: "ارتباط فعال باشد", exact: true })
        .uncheck();
      await dialog
        .getByLabel("دلیل ثبت یا تغییر ارتباط")
        .fill("لغو دسترسی ولی اول برای بررسی پذیرش");
      const box = await dialog.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390);
      await page.screenshot({
        path: "/tmp/arezo-guardians/edit-mobile.png",
        fullPage: false,
      });
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      family = await parent.request.get(familyURL);
      assert.equal(family.status(), 403, "revoked session still sees child");
      await parent.reload();
      await parent
        .getByRole("heading", {
          name: "این پرونده در دسترس شما نیست",
          exact: true,
        })
        .waitFor();
      const secondRecord = await page.request.get(familyURL);
      assert.equal(secondRecord.status(), 200);
      const secondData = await secondRecord.json();
      assert.equal(secondData.education, null);
      assert.equal(secondData.classes.length, 0);
      assert.equal(secondData.units.length, 1);
      await page
        .getByText("لغو دسترسی ولی اول برای بررسی پذیرش", { exact: true })
        .waitFor();
      assert.deepEqual(errors, []);
    } catch (error) {
      await mkdir("/tmp/arezo-guardians", { recursive: true });
      await page
        .screenshot({
          path: "/tmp/arezo-guardians/failure.png",
          fullPage: true,
        })
        .catch(() => {});
      throw error;
    } finally {
      for (const id of created.reverse()) {
        try {
          const p = await page.request.get(
            api + "/deletions/guardian-links/" + id,
          );
          if (p.ok()) {
            const preview = await p.json();
            if (preview.allowed) {
              const d = await page.request.delete(
                api + "/deletions/guardian-links/" + id,
                { data: { requestId: randomUUID(), token: preview.token } },
              );
              assert.equal(d.status(), 200);
            }
          }
        } catch (e) {
          console.error("guardian test cleanup:", String(e));
        }
      }
      await browser.close();
    }
  },
);
