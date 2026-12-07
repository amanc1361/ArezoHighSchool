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
    .map((key) => parts.find((p) => p.type === key)?.value)
    .join("/");
}

async function chooseCatalog(page: Page, label: string, title: string) {
  const scope = page.getByRole("dialog");
  await scope
    .getByRole("button", { name: new RegExp("^" + label + " ") })
    .click();
  await scope
    .getByRole("textbox", { name: "جست‌وجوی " + label, exact: true })
    .fill(title);
  await scope.getByRole("button", { name: new RegExp("^" + title) }).click();
}

test(
  "ثبت‌نام، عضویت کلاس، انتخاب واحد، انتقال تاریخ‌دار و حذف با رابط مشترک",
  { timeout: 180000 },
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
        }),
        api = "/api/centers/school",
        root = "/workspace/school/enrollment",
        suffix = randomUUID().slice(0, 8),
        errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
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
        title: "پایه ثبت‌نام " + suffix,
        active: true,
      });
      const year = await post("years", {
        title: "سال ثبت‌نام " + suffix,
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
        unitMinutes: 60,
        active: true,
        periods: [
          {
            id: "",
            title: "دوره اول",
            startsOn: "2026-01-01",
            endsOn: "2026-06-30",
          },
        ],
      });
      const a = await post("classes", {
          yearId: year.id,
          trackId: track.id,
          gradeId: grade.id,
          code: "a-" + suffix,
          title: "کلاس آغاز " + suffix,
          capacity: 2,
          active: true,
        }),
        b = await post("classes", {
          yearId: year.id,
          trackId: track.id,
          gradeId: grade.id,
          code: "b-" + suffix,
          title: "کلاس مقصد " + suffix,
          capacity: 2,
          active: true,
        });
      const r = await page.request.put(api + "/education/instructors/roya", {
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
      assert.equal(r.status(), 200, await r.text());
      const teacher = await r.json();
      const kind = await post("resource-definitions", {
        kind: "space-type",
        code: suffix,
        title: "نوع فضای ثبت‌نام " + suffix,
        active: true,
      });
      const room = await post("spaces", {
        code: suffix,
        title: "فضای ثبت‌نام " + suffix,
        kindId: kind.id,
        capacity: 20,
        location: "",
        equipment: [],
        active: true,
      });
      const offering = await post("offerings", {
        yearId: year.id,
        periodId: year.periods[0].id,
        classId: a.id,
        courseId: refs.course.id,
        title: "ارائه ثبت‌نام " + suffix,
        capacity: 1,
        theoryMinutes: 60,
        practicalMinutes: 0,
        sessionMinutes: [60],
        spaceKindId: kind.id,
        spaceId: room.id,
        instructors: [{ id: teacher.id }],
        equipment: [],
        active: true,
      });
      const students = await (
        await page.request.get(api + "/enrollment/options?kind=students&q=sara")
      ).json();
      const student = students.items.find(
        (x: { id: string }) => x.id === "sara",
      );
      assert.ok(student);
      await page.goto(root + "?year=" + year.id);
      await page
        .getByRole("button", { name: "+ ثبت‌نام هنرجو", exact: true })
        .click();
      let dialog = page.getByRole("dialog", {
        name: "ثبت‌نام هنرجو در سال تحصیلی",
        exact: true,
      });
      await chooseCatalog(page, "هنرجو", student.title);
      await chooseCatalog(page, "رشتهٔ تحصیلی", track.title);
      await chooseCatalog(page, "پایهٔ تحصیلی", grade.title);
      await mkdir("/tmp/arezo-enrollment", { recursive: true });
      await page.screenshot({
        path: "/tmp/arezo-enrollment/create-desktop.png",
        fullPage: false,
      });
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await page
        .getByRole("link", { name: "پرونده و انتخاب واحد", exact: true })
        .click();
      await page.waitForURL(/\/enrollment\/[0-9a-f-]{36}$/);
      const id = new URL(page.url()).pathname.split("/").at(-1)!;
      await page
        .getByRole("button", { name: "+ عضویت در کلاس", exact: true })
        .click();
      dialog = page.getByRole("dialog", {
        name: "تخصیص هنرجو به کلاس",
        exact: true,
      });
      await chooseCatalog(page, "کلاس", a.title);
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("heading", { name: a.title, exact: true }).waitFor();
      await page.getByRole("link", { name: /^انتخاب واحد/ }).click();
      await page
        .getByRole("button", { name: "+ انتخاب واحد", exact: true })
        .click();
      dialog = page.getByRole("dialog", {
        name: "انتخاب واحد هنرجو",
        exact: true,
      });
      await chooseCatalog(page, "ارائهٔ درس", offering.title);
      assert.equal(
        await dialog.getByLabel("تا تاریخ", { exact: true }).inputValue(),
        persian("2026-06-30"),
        "period end did not update visibly",
      );
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await page
        .getByRole("heading", { name: offering.title, exact: true })
        .waitFor();
      await page.goto(root + "/" + id);
      await page
        .getByRole("button", { name: "انتقال کلاس", exact: true })
        .click();
      dialog = page.getByRole("dialog", {
        name: "انتقال به کلاس دیگر",
        exact: true,
      });
      await chooseCatalog(page, "کلاس مقصد", b.title);
      await dialog.getByLabel("تاریخ مؤثر انتقال").fill(persian("2026-03-01"));
      await dialog
        .getByLabel("دلیل انتقال")
        .fill("انتقال برای تکمیل ظرفیت آموزشی");
      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("heading", { name: b.title, exact: true }).waitFor();
      const saved = await (
        await page.request.get(api + "/enrollment/" + id)
      ).json();
      assert.equal(saved.classes.length, 2);
      assert.equal(saved.classes[0].endsOn, "2026-02-28");
      assert.equal(saved.units[0].endsOn, "2026-02-28");
      await page.screenshot({
        path: "/tmp/arezo-enrollment/profile-desktop.png",
        fullPage: true,
      });
      await page
        .getByRole("link", { name: "تاریخچهٔ تغییرات", exact: true })
        .click();
      await page
        .getByText("انتقال برای تکمیل ظرفیت آموزشی", { exact: false })
        .waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(root + "/" + id);
      await page.getByRole("heading", { name: b.title, exact: true }).waitFor();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.screenshot({
        path: "/tmp/arezo-enrollment/profile-mobile.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "+ عضویت در کلاس", exact: true })
        .click();
      dialog = page.getByRole("dialog", {
        name: "تخصیص هنرجو به کلاس",
        exact: true,
      });
      await dialog.getByRole("button", { name: /^کلاس / }).waitFor();
      const box = await dialog.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390);
      await page.screenshot({
        path: "/tmp/arezo-enrollment/dialog-mobile.png",
        fullPage: false,
      });
      await dialog.getByRole("button", { name: "انصراف", exact: true }).click();
      await page.getByRole("link", { name: /^انتخاب واحد/ }).click();
      const unitCard = page
        .locator("article")
        .filter({ hasText: offering.title });
      await unitCard.getByRole("button", { name: "حذف", exact: true }).click();
      const del = page.getByRole("dialog", { name: "حذف رکورد", exact: true });
      await del.getByRole("checkbox").check();
      await del.getByRole("button", { name: "حذف رکورد", exact: true }).click();
      await del.waitFor({ state: "hidden" });
      await page
        .getByRole("heading", {
          name: "هنوز درسی انتخاب نشده است",
          exact: true,
        })
        .waitFor();
      const studentPage = await browser.newPage({ baseURL });
      await studentPage.goto("/login/school");
      await studentPage.getByLabel("شماره موبایل یا نام کاربری").fill("sara");
      await studentPage
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await studentPage
        .getByRole("button", { name: "ورود", exact: true })
        .click();
      await studentPage.waitForURL("**/workspace/school");
      assert.equal(
        (await studentPage.request.get(api + "/enrollment/" + id)).status(),
        403,
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
