import { test } from "node:test";
import { normalizeDigits } from "../lib/locale.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { educationReferences, chooseCatalog } from "./fixtures/education.mts";

test(
  "مشخصات تدریس سالانه، زمان آزاد، استثنا، بازخوانی و منع دسترسی",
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
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      const refs = await educationReferences(page.request),
        yearResponse = await page.request.post(
          "/api/centers/school/education/years",
          {
            data: {
              requestId: randomUUID(),
              expectedRevision: 0,
              value: {
                id: "",
                revision: 0,
                title: "سال پذیرش دبیر " + randomUUID().slice(0, 8),
                startsOn: "2026-09-23",
                endsOn: "2027-06-22",
                unitMinutes: 45,
                active: true,
                periods: [],
              },
            },
          },
        );
      assert.equal(yearResponse.status(), 200);
      const year = await yearResponse.json();
      await page
        .getByRole("link", { name: "دبیران و ظرفیت تدریس", exact: true })
        .click();
      await page.goto("/workspace/school/instructors?year=" + year.id);
      await page.getByLabel("جست‌وجوی دبیر", { exact: true }).fill("roya");
      await page.getByRole("button", { name: "جست‌وجو", exact: true }).click();
      await page.getByRole("link", { name: /تکمیل مشخصات/ }).click();
      await chooseCatalog(page, "افزودن درس قابل‌تدریس", refs.course.title);
      await page
        .getByLabel("حداکثر ساعت تدریس روزانه", { exact: true })
        .fill("۶");
      await page
        .getByLabel("حداکثر ساعت تدریس هفتگی", { exact: true })
        .fill("۱۲");
      await page.screenshot({
        path: "/tmp/arezo-instructor-settings-1440.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: /^۲زمان آزاد هفتگی$|زمان آزاد هفتگی/ })
        .click();
      await page
        .getByRole("button", { name: "+ افزودن بازهٔ زمانی", exact: true })
        .click();
      await page.getByLabel("شنبه — پایان ۱", { exact: true }).fill("12:00");
      await page.getByRole("button", { name: /^دوشنبه/ }).click();
      await page
        .getByRole("button", { name: "+ افزودن بازهٔ زمانی", exact: true })
        .click();
      await page.getByLabel("دوشنبه — شروع ۱", { exact: true }).fill("10:00");
      await page.getByLabel("دوشنبه — پایان ۱", { exact: true }).fill("14:00");
      await page.screenshot({
        path: "/tmp/arezo-instructor-week-1440.png",
        fullPage: true,
      });
      await page.getByRole("button", { name: /استثناهای تاریخ/ }).click();
      await page
        .getByRole("button", { name: "+ افزودن استثنای تاریخ", exact: true })
        .click();
      await page
        .getByLabel("تاریخ استثنای ۱", { exact: true })
        .fill("۱۴۰۵/۰۹/۱۵");
      await page.getByLabel("توضیح", { exact: true }).fill("مرخصی یک‌روزه");
      await page
        .getByRole("button", { name: "+ افزودن استثنای تاریخ", exact: true })
        .click();
      await page
        .getByLabel("تاریخ استثنای ۲", { exact: true })
        .fill("۱۴۰۵/۰۹/۱۶");
      await page
        .getByLabel("توضیح", { exact: true })
        .last()
        .fill("مرخصی یک‌روزه");
      await page
        .getByRole("button", { name: "حذف استثنای ۱", exact: true })
        .click();
      assert.equal(
        normalizeDigits(
          await page
            .getByLabel("تاریخ استثنای ۱", { exact: true })
            .inputValue(),
        ),
        "1405/09/16",
      );
      const save = page.waitForResponse(
        (r) =>
          r.request().method() === "PUT" &&
          r.url().endsWith("/education/instructors/roya"),
      );
      await page
        .getByRole("button", { name: "ذخیرهٔ مشخصات تدریس", exact: true })
        .click();
      const response = await save;
      assert.equal(response.status(), 200);
      const saved = await (
        await page.request.get(
          "/api/centers/school/education/instructors/roya?yearId=" + year.id,
        )
      ).json();
      assert.equal(saved.dailyMinutes, 270);
      assert.equal(saved.weeklyMinutes, 540);
      assert.equal(saved.exceptions[0].ranges.length, 0);
      assert.equal(saved.courses[0].id, refs.course.id);
      assert.equal(saved.revision, 1);
      const command = response.request().postDataJSON();
      const duplicate = await page.request.put(
        "/api/centers/school/education/instructors/roya",
        { data: command },
      );
      assert.equal(duplicate.status(), 200);
      assert.equal((await duplicate.json()).revision, 1);
      const stale = await page.request.put(
        "/api/centers/school/education/instructors/roya",
        { data: { ...command, requestId: randomUUID() } },
      );
      assert.equal(stale.status(), 409);
      await page
        .getByRole("status")
        .filter({ hasText: "مشخصات تدریس در سرور ذخیره شد" })
        .waitFor();
      await page.reload();
      assert.equal(
        await page
          .getByLabel("حداکثر ساعت تدریس روزانه", { exact: true })
          .inputValue(),
        "6",
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: /زمان آزاد هفتگی/ }).click();
      await page.screenshot({
        path: "/tmp/arezo-instructor-week-390.png",
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.getByRole("button", { name: /استثناهای تاریخ/ }).click();
      await page.screenshot({
        path: "/tmp/arezo-instructor-exceptions-390.png",
        fullPage: true,
      });
      assert.equal(
        await page.getByLabel("توضیح", { exact: true }).inputValue(),
        "مرخصی یک‌روزه",
      );
      await page.getByRole("link", { name: /فهرست دبیران/ }).click();
      await page.screenshot({
        path: "/tmp/arezo-instructor-list-390.png",
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      const nav = page.getByRole("navigation", {
        name: "دسترسی سریع",
        exact: true,
      });
      assert.ok(
        (await nav.evaluate((el) => el.getBoundingClientRect().height)) < 100,
      );
      await nav.locator(".workspace-mobile-sections > summary").click();
      await nav.locator("summary").filter({ hasText: "سنجش و آزمون" }).click();
      await nav.getByRole("link", { name: /بانک سؤال/ }).click();
      await page
        .getByRole("heading", { name: "بانک سؤال", exact: true })
        .waitFor();
      await nav.locator(".workspace-mobile-sections > summary").click();
      await nav.locator("summary").filter({ hasText: "آموزش و برنامه‌ریزی" }).click();
      await nav.getByRole("link", { name: /دبیران و ظرفیت تدریس/ }).click();
      await page
        .getByRole("heading", { name: "دبیران و ظرفیت تدریس", exact: true })
        .waitFor();
      const teacher = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
      assert.equal((await teacher.request.post("/api/session", {
        data: { username: "roya", password: "Arezo-demo-1405", center: "school" },
      })).status(), 204);
      await teacher.goto("/workspace/school");
      await teacher.locator(".dashboard-shortcuts").getByRole("link", { name: "زمان‌های آزاد من" }).click();
      await teacher.getByRole("heading", { name: "زمان‌های آزاد من", exact: true }).waitFor();
      const skipLink = teacher.locator(".skip-link");
      assert.equal(await skipLink.evaluate((link) => getComputedStyle(link).clipPath), "inset(50%)");
      await skipLink.focus();
      assert.equal(await skipLink.evaluate((link) => getComputedStyle(link).clipPath), "none");
      await teacher.getByLabel("سال تحصیلی", { exact: true }).selectOption(year.id);
      await teacher.getByRole("button", { name: "+ افزودن بازهٔ زمانی", exact: true }).click();
      await teacher.getByLabel("شنبه — شروع ۱", { exact: true }).fill("09:00");
      await teacher.getByLabel("شنبه — پایان ۱", { exact: true }).fill("11:30");
      await teacher.getByRole("button", { name: /^دوشنبه/ }).click();
      await teacher.getByLabel("کپی بازه‌های یک روز دیگر").selectOption("0");
      await teacher.getByRole("button", { name: "ثبت زمان‌های آزاد", exact: true }).click();
      await teacher.getByText("زمان‌های شما ثبت شد و مدیریت مدرسه می‌تواند آن‌ها را ببیند.").waitFor();
      await teacher.reload();
      await teacher.getByLabel("سال تحصیلی", { exact: true }).selectOption(year.id);
      assert.equal(await teacher.getByLabel("شنبه — شروع ۱", { exact: true }).inputValue(), "09:00");
      assert.equal(await teacher.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await teacher.screenshot({ path: "/tmp/arezo-my-availability-390.png", fullPage: true });
      for (const width of [320, 1440]) {
        await teacher.setViewportSize({ width, height: 900 });
        assert.equal(await teacher.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await teacher.screenshot({ path: `/tmp/arezo-my-availability-${width}.png`, fullPage: true });
      }
      const profile = "/api/centers/school/education/instructors/roya?yearId=" + year.id;
      assert.deepEqual((await (await page.request.get(profile)).json()).availability, saved.availability);
      await page.goto("/workspace/school/instructors?year=" + year.id + "&q=roya");
      await page.getByText("زمان اعلامی دبیر برای بررسی", { exact: true }).waitFor();
      await page.getByRole("link", { name: "ویرایش مشخصات", exact: true }).click();
      await page.getByRole("button", { name: "استفاده از زمان‌های دبیر", exact: true }).click();
      await page.getByRole("button", { name: "ذخیرهٔ مشخصات تدریس", exact: true }).click();
      await page.getByText("مشخصات تدریس در سرور ذخیره شد.").waitFor();
      const applied = await (await page.request.get(profile)).json();
      assert.deepEqual(applied.availability, [
        { day: 0, start: 540, end: 690 }, { day: 2, start: 540, end: 690 },
      ]);
      assert.deepEqual(applied.courses, saved.courses);
      assert.deepEqual(applied.exceptions, saved.exceptions);
      const student = await browser.newPage({ baseURL });
      await student.goto("/login/school");
      await student.getByLabel("شماره موبایل یا نام کاربری").fill("sara");
      await student
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await student.getByRole("button", { name: "ورود", exact: true }).click();
      await student.waitForURL("**/workspace/school");
      assert.equal((await student.request.get("/api/centers/school/education/my-availability")).status(), 403);
      assert.equal(
        (
          await student.request.get(
            "/api/centers/school/education/instructors?yearId=" + year.id,
          )
        ).status(),
        403,
      );
      assert.equal(
        (
          await student.request.get(
            "/api/centers/school/education/instructors/roya?yearId=" + year.id,
          )
        ).status(),
        403,
      );
    } finally {
      await browser.close();
    }
  },
);
