import { educationReferences, chooseCatalog } from "./fixtures/education.mts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

test("تألیف سؤال تصویری، پیش‌نمایش، نسخهٔ تازه و بازخوانی نسخهٔ قدیمی", async () => {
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
    await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
    await page.getByRole("button", { name: "ورود", exact: true }).click();
    await page.waitForURL("**/workspace/school");
    await page.goto("/workspace/school/questions");
    await page.getByRole("link", { name: /تألیف سؤال/ }).click();
    const refs = await educationReferences(page.request);
    const prompt = "تحلیل رنگ در نقاشی " + randomUUID();
    await page.getByLabel("متن سؤال", { exact: true }).fill(prompt);
    await page.getByText("تصویر و مرجع سؤال", { exact: true }).click();
    const upload = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith("/questions/images"),
    );
    await page
      .getByLabel("تصویر اثر هنری", { exact: true })
      .setInputFiles(
        fileURLToPath(new URL("./fixtures/question.png", import.meta.url)),
      );
    assert.equal((await upload).status(), 201);
    await page
      .getByLabel("توضیح تصویر", { exact: true })
      .fill("نقطهٔ مرجع برای آزمون بارگذاری");
    for (const [i, text] of [
      "تضاد سرد و گرم",
      "یکسانی سطوح",
      "حذف سایه‌ها",
      "تکرار عمودی",
    ].entries())
      await page
        .getByLabel("متن گزینهٔ " + (i + 1).toLocaleString("fa"), {
          exact: true,
        })
        .fill(text);
    await page.getByLabel("گزینهٔ صحیح ۱", { exact: true }).check();
    await chooseCatalog(page, "درس", refs.course.title);
    await page.getByLabel("مهارت", { exact: true }).fill("تحلیل تصویر");
    await page
      .getByLabel("بارم", { exact: true })
      .fill("۱٫۵".replace("٫", "."));
    await page.getByLabel("ترتیب گزینه‌ها ثابت بماند").check();
    await page
      .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
      .click();
    await page.waitForURL(/\/questions\/[0-9a-f-]{36}$/);
    const path = new URL(page.url()).pathname;
    await page.getByRole("navigation", { name: "نسخه‌های سؤال" }).waitFor();
    await page.getByLabel("متن سؤال", { exact: true }).waitFor();
    await page.reload();
    assert.equal(
      await page.getByLabel("متن سؤال", { exact: true }).inputValue(),
      prompt,
    );
    await page
      .getByLabel("متن سؤال", { exact: true })
      .fill(prompt + " ویرایش دوم");
    const save = page.waitForResponse(
      (r) => r.request().method() === "PUT" && r.url().includes("/questions/"),
    );
    await page
      .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
      .click();
    assert.equal((await save).status(), 200);
    await page
      .getByText("نسخهٔ ۲ در سرور ذخیره شد.", { exact: true })
      .waitFor();
    await page.goto(path + "?version=1");
    await page.getByRole("heading", { name: prompt, exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
        .count(),
      0,
    );
    await page.goto(path);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.getByRole("button", { name: "پیش‌نمایش", exact: true }).click();
    await page
      .getByRole("button", { name: "بزرگ‌نمایی تصویر", exact: true })
      .click();
    await page.getByRole("dialog").waitFor();
    assert.equal(
      await page
        .getByRole("dialog")
        .evaluate((d) => d.parentElement === document.body),
      true,
    );
    await page.getByRole("button", { name: "بستن تصویر" }).click();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  } finally {
    await browser.close();
  }
});
