import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
import {classroomFamilyAcceptance,phaseSixCapture} from "./fixtures/classroom-family.mts";
import { classroomFixture } from "./fixtures/classroom.mts";
function persian(date: string) {
  const parts = new Intl.DateTimeFormat("en-u-ca-persian", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(date + "T12:00:00Z"));
  return ["year", "month", "day"]
    .map((k) => parts.find((p) => p.type === k)?.value)
    .join("/");
}
async function login(page: Page, user: string) {
  await page.goto("/login/school");
  await page.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await page.waitForURL("**/workspace/school");
}
test(
  "میزکار درس، تکلیف، فایل خصوصی، تحویل اصلاحی و انتشار نمره",
  { timeout: 180000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL);
    assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
    assert.ok(!baseURL.includes(":3000"));
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN,
        headless: true,
        args: ["--no-sandbox"],
      }),
      page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(20000);
    try {
      await login(page, "manager");
      const f = await classroomFixture(page);
      const courseRoot = "/workspace/school/classroom/" + f.offering.id,
        api = "/api/centers/school/classroom";
      const teacher = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      teacher.on("pageerror", (e) => errors.push(e.message));
      await login(teacher, "roya");
      await teacher.goto(courseRoot + "?tab=activities");
      await teacher
        .getByRole("heading", { name: f.offering.title, exact: true })
        .waitFor();
      await teacher
        .getByRole("link", { name: "تعریف فعالیت جدید +", exact: true })
        .click();
      await teacher
        .getByLabel("عنوان فعالیت", { exact: true })
        .fill("تمرین طراحی میزکار");
      await teacher
        .getByLabel("پودمان فعالیت", { exact: true })
        .selectOption("2");
      await teacher
        .getByLabel("شرح و راهنمای فعالیت", { exact: true })
        .fill("یک ترکیب رنگی اجرا و توضیح روش کار را ارسال کنید.");
      await teacher.locator("summary").filter({hasText: "تنظیمات بیشتر"}).click();
      await teacher
        .getByLabel("آغاز دسترسی — تاریخ شمسی", { exact: true })
        .fill(persian(f.referenceDate));
      await teacher
        .getByLabel("آغاز دسترسی — ساعت", { exact: true })
        .fill("00:00");
      await teacher
        .getByRole("button", { name: "ذخیرهٔ پیش‌نویس", exact: true })
        .click();
      await teacher.waitForURL(/\/activities\/[0-9a-f-]+$/);
      const activity = teacher.url().split("/").pop()!;
      await teacher.getByLabel("افزودن فایل", { exact: true }).setInputFiles({
        name: "راهنمای تمرین.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("راهنمای تمرین طراحی"),
      });
      await teacher.getByText("راهنمای تمرین.txt", { exact: true }).waitFor();
      await teacher
        .getByRole("button", { name: "ذخیرهٔ پیش‌نویس", exact: true })
        .click();
      await teacher.locator("summary").filter({hasText:"مدیریت فعالیت"}).click();
      await teacher
        .getByRole("button", { name: "بررسی انتشار", exact: true })
        .waitFor();
      await mkdir("/tmp/arezo-classroom", { recursive: true });
      await teacher.screenshot({
        path: "/tmp/arezo-classroom/activity-desktop.png",
        fullPage: true,
      });
      await phaseSixCapture(teacher,"activity-draft");
      await teacher.setViewportSize({ width: 390, height: 844 });
      assert.ok(
        await teacher.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await teacher.screenshot({
        path: "/tmp/arezo-classroom/activity-mobile.png",
        fullPage: true,
      });
      await teacher.setViewportSize({ width: 1440, height: 1000 });
      const student = await browser.newPage({
        baseURL,
        viewport: { width: 390, height: 844 },
      });
      student.on("pageerror", (e) => errors.push(e.message));
      await login(student, "sara");
      assert.equal(
        (await student.request.get(api + "/activities/" + activity)).status(),
        403,
      );
      await teacher
        .getByRole("button", { name: "بررسی انتشار", exact: true })
        .click();
      await teacher
        .getByLabel("دلیل عملیات", { exact: true })
        .fill("انتشار تمرین پودمان رنگ‌شناسی");
      await teacher.getByRole("checkbox", { name: /اثر این عملیات/ }).check();
      await teacher
        .getByRole("button", { name: "تأیید انتشار", exact: true })
        .click();
      await teacher
        .getByRole("heading", {
          name: "تحویل‌ها و ارزیابی هنرجویان",
          exact: true,
        })
        .waitFor();
      await student.goto(courseRoot);
      await student
        .getByRole("link", { name: "بازکردن فعالیت تمرین طراحی میزکار", exact: true })
        .click();
      await student
        .getByRole("link", {
          name: "تحویل‌های من و نتیجهٔ ارزیابی ←",
          exact: true,
        })
        .click();
      await student
        .getByLabel("متن تحویل", { exact: true })
        .fill("نسخهٔ نخست تمرین هنرجو");
      await student.getByLabel("افزودن فایل", { exact: true }).setInputFiles({
        name: "تمرین هنرجو.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("اثر هنرجو"),
      });
      await student.getByText("تمرین هنرجو.txt", { exact: true }).waitFor();
      await student.getByRole("checkbox").check();
      await student
        .getByRole("button", { name: "ثبت تحویل", exact: true })
        .click();
      await student
        .getByText("تحویل شما با نسخهٔ جدید ثبت شد.", { exact: true })
        .waitFor();
      await student.locator(".learning-submission").waitFor();
      await student.screenshot({
        path: "/tmp/arezo-classroom/submission-mobile.png",
        fullPage: true,
      });
      await phaseSixCapture(student,"student-submission");
      await teacher.reload();
      await teacher
        .getByRole("link", { name: "تحویل و بازخورد ←", exact: true })
        .click();
      await teacher.getByLabel("نمرهٔ ارزیابی", { exact: true }).fill("۱۸٫۵");
      await teacher
        .getByLabel("بازخورد دبیر", { exact: true })
        .fill("DRAFT_PRIVATE_FEEDBACK");
      await teacher.getByRole("checkbox").check();
      await teacher
        .getByRole("button", { name: "ذخیرهٔ پیش‌نویس ارزیابی", exact: true })
        .click();
      await teacher
        .getByText(
          "پیش‌نویس ارزیابی ذخیره شد؛ هنوز برای هنرجو منتشر نشده است.",
          { exact: true },
        )
        .waitFor();
      const hidden = await student.request.get(
        api + "/activities/" + activity + "/work",
      );
      assert.equal(hidden.status(), 200);
      assert.ok(!(await hidden.text()).includes("DRAFT_PRIVATE_FEEDBACK"));
      await student
        .getByLabel("متن تحویل", { exact: true })
        .fill("نسخهٔ اصلاحی تمرین هنرجو");
      await student.getByRole("checkbox").check();
      await student
        .getByRole("button", { name: "ثبت تحویل", exact: true })
        .click();
      await student.getByText("تحویل نسخهٔ ۲", { exact: true }).waitFor();
      await teacher
        .getByRole("button", { name: /^(صرف‌نظر از تغییرات و بازخوانی|بازخوانی وضعیت)$/ })
        .click();
      await teacher
        .getByText(
          "آخرین پیش‌نویس مربوط به تحویل قبلی است؛ نسخهٔ جدید را بررسی و ارزیابی تازه ثبت کنید.",
          { exact: true },
        )
        .waitFor();
      await teacher.getByLabel("نمرهٔ ارزیابی", { exact: true }).fill("۱۹");
      await teacher
        .getByLabel("بازخورد دبیر", { exact: true })
        .fill("ترکیب رنگی نسخهٔ دوم بهتر شده است.");
      await teacher
        .getByLabel("دلیل ثبت، اصلاح یا انتشار", { exact: true })
        .fill("بررسی تحویل اصلاحی");
      await teacher.getByRole("checkbox").check();
      await teacher
        .getByRole("button", { name: "ذخیرهٔ پیش‌نویس ارزیابی", exact: true })
        .click();
      await teacher
        .getByText(
          "پیش‌نویس ارزیابی ذخیره شد؛ هنوز برای هنرجو منتشر نشده است.",
          { exact: true },
        )
        .waitFor();
      await teacher
        .getByLabel("دلیل ثبت، اصلاح یا انتشار", { exact: true })
        .fill("انتشار نتیجهٔ نهایی این تمرین");
      await teacher.getByRole("checkbox").check();
      await teacher
        .getByRole("button", { name: "انتشار نمره و بازخورد", exact: true })
        .click();
      await teacher
        .getByText("نمره و بازخورد برای هنرجو منتشر شد.", { exact: true })
        .waitFor();
      await student
        .getByRole("button", { name: /^(صرف‌نظر از تغییرات و بازخوانی|بازخوانی وضعیت)$/ })
        .click();
      await student
        .locator(".learning-score")
        .getByText("۱۹ از ۲۰", { exact: true })
        .waitFor();
      assert.equal(
        await student
          .getByRole("button", { name: "ثبت تحویل", exact: true })
          .count(),
        0,
      );
      await student.goto(courseRoot);
      await student
        .getByRole("button", { name: "دفتر نمره", exact: true })
        .click();
      await student.getByText("۱۹ از ۲۰", { exact: true }).waitFor();
      await student.screenshot({
        path: "/tmp/arezo-classroom/gradebook-mobile.png",
        fullPage: true,
      });
      assert.ok(
        await student.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await teacher.screenshot({
        path: "/tmp/arezo-classroom/review-desktop.png",
        fullPage: true,
      });
      await phaseSixCapture(teacher,"teacher-review");
      await phaseSixCapture(student,"student-gradebook");
      if(process.env.AREZO_PHASE6_ACCEPTANCE === "true") await classroomFamilyAcceptance(browser,page,student,f,activity);
      assert.deepEqual(errors, []);
      await student.close();
      await teacher.close();
    } catch (e) {
      await mkdir("/tmp/arezo-classroom", { recursive: true });
      for (const [i, p] of browser
        .contexts()
        .flatMap((c) => c.pages())
        .entries()) {
        await p.screenshot({
          path: "/tmp/arezo-classroom/failure-" + i + ".png",
          fullPage: true,
        });
        console.log(
          "Failure page",
          i,
          p.url(),
          (await p.locator("body").innerText()).slice(0, 3500),
        );
      }
      throw e;
    } finally {
      await browser.close();
    }
  },
);
