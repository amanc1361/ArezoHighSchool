import { educationReferences } from "./fixtures/education.mts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

test("ساخت و پیش‌نمایش و انتشار آزمون با تاریخ شمسی و مخاطب مشخص", async () => {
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
    const refs = await educationReferences(page.request);
    const questionRoot = "/api/centers/school/questions";
    const image = await page.request.post(questionRoot + "/images", {
      multipart: {
        image: {
          name: "reference.png",
          mimeType: "image/png",
          buffer: await readFile(
            new URL("./fixtures/question.png", import.meta.url),
          ),
        },
      },
    });
    assert.equal(image.status(), 201);
    const prompt = "سؤال آزمون انتشار " + randomUUID();
    const question = await page.request.post(questionRoot, {
      data: {
        requestId: randomUUID(),
        expectedVersion: 0,
        key: 0,
        content: {
          prompt,
          choices: ["پاسخ یک", "پاسخ دو"],
          imageId: (await image.json()).id,
          alt: "مرجع سؤال",
          courseId: refs.course.id,
          topicId: refs.topic.id,
          subject: refs.course.title,
          topic: "رنگ",
          skill: "تحلیل",
          source: "دادهٔ پذیرش",
          difficulty: "medium",
          points100: 250,
          fixedOptions: true,
        },
      },
    });
    assert.equal(question.status(), 200);
    await page.goto("/workspace/school/exams");
    await page.getByRole("link", { name: /ساخت آزمون/ }).click();
    const title = "آزمون پذیرش " + randomUUID();
    await page.getByLabel("عنوان آزمون", { exact: true }).fill(title);
    const parts = new Intl.DateTimeFormat("en-u-ca-persian", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(Date.now() + 86400000));
    const date = ["year", "month", "day"]
      .map((type) => parts.find((p) => p.type === type)?.value)
      .join("/");
    await page
      .getByLabel("آغاز دسترسی — تاریخ شمسی", { exact: true })
      .fill(date);
    await page.getByLabel("آغاز دسترسی — ساعت", { exact: true }).fill("09:00");
    await page
      .getByLabel("پایان دسترسی — تاریخ شمسی", { exact: true })
      .fill(date);
    await page.getByLabel("پایان دسترسی — ساعت", { exact: true }).fill("11:00");
    await page.getByLabel("مدت آزمون، دقیقه", { exact: true }).fill("۳۰");
    await page.getByRole("button", { name: /^هنرجویان مشخص/ }).click();
    await page
      .getByLabel("جست‌وجوی هنرجویان مشخص", { exact: true })
      .fill("سارا");
    await page.getByRole("checkbox", { name: /سارا امینی/ }).check();
    await page.getByRole("button", { name: /ادامه به انتخاب سؤال/ }).click();
    await page.getByLabel("جست‌وجوی سؤال", { exact: true }).fill(prompt);
    await page.getByRole("checkbox", { name: new RegExp(prompt) }).check();
    await page
      .getByRole("button", { name: "ذخیره و پیش‌نمایش", exact: true })
      .click();
    await page.waitForURL(/\/exams\/[0-9a-f-]{36}$/);
    const path = new URL(page.url()).pathname;
    await page
      .getByRole("heading", { name: title, exact: true })
      .first()
      .waitFor();
    const id = path.split("/").pop();
    let preview = await (
      await page.request.get("/api/centers/school/exams/" + id)
    ).json();
    assert.equal(preview.points100, 250);
    assert.equal(preview.images, 1);
    assert.equal(preview.audience, 1);
    await page.reload();
    await page
      .getByRole("button", { name: "انتشار آزمون", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    assert.equal(
      await dialog.evaluate((d) => d.parentElement === document.body),
      true,
    );
    await page.screenshot({ path: "/tmp/arezo-modal-exam-publish.png" });
    await dialog.getByRole("checkbox").check();
    const publish = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/publish"),
    );
    await dialog
      .getByRole("button", { name: "تأیید و انتشار", exact: true })
      .click();
    assert.equal((await publish).status(), 200);
    await page
      .getByText("نسخهٔ منتشرشده ثبت شده است.", { exact: false })
      .waitFor();
    await page.reload();
    preview = await (
      await page.request.get("/api/centers/school/exams/" + id)
    ).json();
    assert.ok(preview.publishedAt);
    assert.equal(preview.canEdit, false);
    assert.equal(JSON.stringify(preview).includes('"key"'), false);
    await page.setViewportSize({ width: 390, height: 900 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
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
    const student = await browser.newPage({ baseURL });
    await student.goto("/login/school");
    await student.getByLabel("شماره موبایل یا نام کاربری").fill("sara");
    await student
      .getByLabel("رمز عبور", { exact: true })
      .fill("Arezo-demo-1405");
    await student.getByRole("button", { name: "ورود", exact: true }).click();
    await student.waitForURL("**/workspace/school");
    await student.goto("/workspace/school/exams");
    await student.getByRole("heading", { name: title, exact: true }).waitFor();
    assert.equal(
      (await student.request.get("/api/centers/school/exams/" + id)).status(),
      403,
    );
  } finally {
    await browser.close();
  }
});
