import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { chooseCatalog } from "./fixtures/education.mts";
test(
  "رشتهٔ فنی، درس پودمانی و فاصلهٔ فرم‌های آموزش",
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
        }),
        suffix = randomUUID().slice(0, 8),
        root = "/workspace/school/education";
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      await page.goto(root + "?tab=track");
      await page
        .getByRole("button", { name: "+ تعریف رشته", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: /شاخهٔ تحصیلی/ })
        .selectOption("technical");
      const track = "گرافیک " + suffix;
      await page.getByLabel("نام رشته", { exact: true }).fill(track);
      await page.getByLabel("کد رشته", { exact: true }).fill(suffix);
      async function save() {
        await page
          .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
          .click();
        await page.getByRole("dialog").waitFor({ state: "hidden" });
      }
      await save();
      await page.goto(root + "?tab=course");
      await page
        .getByRole("button", { name: "+ تعریف درس", exact: true })
        .click();
      await chooseCatalog(page, "رشتهٔ تحصیلی", track);
      const course = "طراحی پایه " + suffix;
      await page.getByLabel("نام درس", { exact: true }).fill(course);
      await page.getByLabel("کد درس", { exact: true }).fill(suffix);
      await page
        .getByRole("combobox", { name: /نوع درس/ })
        .selectOption("modular");
      for (let i = 1; i <= 5; i++)
        await page
          .getByLabel("عنوان پودمان " + i.toLocaleString("fa"), { exact: true })
          .fill("مهارت " + i.toLocaleString("fa"));
      await page.screenshot({
        path: "/tmp/course-form-1440.png",
        fullPage: false,
      });
      assert.equal(
        await page.getByRole("dialog").evaluate((d) => {
          const f = d.querySelector("form")!;
          return f.getBoundingClientRect().width >= d.clientWidth - 2;
        }),
        true,
      );
      await save();
      await page.reload();
      await page.getByRole("cell", { name: course, exact: false }).waitFor();
      await page.getByRole("row").filter({hasText:course}).getByText("۵ پودمان", { exact: true }).click();
      await page.screenshot({
        path: "/tmp/course-list-1440.png",
        fullPage: true,
      });
      assert.equal(
        await page.getByRole("link", { name: "مبحث‌ها", exact: true }).count(),
        0,
      );
      assert.equal(
        await page
          .getByRole("link", { name: "برنامهٔ درسی", exact: true })
          .count(),
        0,
      );
      const r = await page.request.get(
        "/api/centers/school/education/catalog?kind=course&q=" +
          encodeURIComponent(course),
      );
      assert.equal(r.status(), 200);
      const result = await r.json();
      assert.equal(result.items[0].modules.length, 5);
      assert.equal(result.items[0].courseType, "modular");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: "/tmp/course-list-390.png",
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page
        .getByRole("row")
        .filter({ hasText: course })
        .getByRole("button", { name: "ویرایش", exact: true })
        .click();
      await page.screenshot({
        path: "/tmp/course-form-390.png",
        fullPage: false,
      });
      assert.equal(
        await page
          .getByRole("dialog")
          .evaluate((el) => el.scrollWidth > el.clientWidth),
        false,
      );
    } finally {
      await browser.close();
    }
  },
);
