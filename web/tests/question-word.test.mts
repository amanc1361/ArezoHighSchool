import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright-core";
test(
  "Word review, atomic confirmation, historical export and responsive layout",
  { timeout: 180000 },
  async () => {
    assert.equal(process.env.AREZO_WORD_TEST_WRITES, "isolated");
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL && new URL(baseURL).port === "3101");
    const dir = "/tmp/arezo-word-acceptance";
    await fs.mkdir(dir, { recursive: true });
    const b = await chromium.launch({ executablePath: process.env.CHROME_BIN });
    try {
      const p = await b.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      const errors: string[] = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto("/login/school");
      await p.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await p.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
      await p.getByRole("button", { name: "ورود", exact: true }).click();
      await p.waitForURL("**/workspace/school");
      await p.goto("/workspace/school/questions/word");
      const template = await p.request.get(
        "/api/centers/school/question-word/template",
      );
      assert.equal(template.status(), 200);
      const data = await template.body();
      await fs.writeFile(dir + "/template-api.docx", data);
      await p
        .getByLabel("فایل سؤال‌ها")
        .setInputFiles({
          name: "invalid.docx",
          mimeType: "application/octet-stream",
          buffer: Buffer.from("broken"),
        });
      await p.getByRole("button", { name: "بارگذاری برای بازبینی" }).click();
      await p.getByRole("status").filter({ hasText: "معتبر نیست" }).waitFor();
      await p
        .getByLabel("فایل سؤال‌ها")
        .setInputFiles({
          name: "questions.docx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: data,
        });
      const staged = p.waitForResponse(
        (r) =>
          r.url().endsWith("/question-word/batches") &&
          r.request().method() === "POST",
      );
      await p.getByRole("button", { name: "بارگذاری برای بازبینی" }).click();
      const sr = await staged;
      assert.equal(sr.status(), 200, await sr.text());
      const batch = await sr.json();
      assert.equal(batch.payload.rows.length, 10);
      await p.locator(".question-word-row").first().waitFor();
      await p.getByRole("alert").filter({ hasText: "درس مشترک این دسته" }).waitFor();
      assert.equal(await p.getByText("۱۰ سؤال برای ثبت نهایی ناقص است").count(), 0);
      assert.equal(
        await p
          .getByRole("button", { name: "ثبت نهایی در بانک سؤال" })
          .isDisabled(),
        true,
      );
      await p
        .getByRole("button", { name: /^درس مشترک سؤال‌های این دسته/ })
        .click();
      await p.locator(".record-picker-options button").first().click();
      await p.getByRole("alert").filter({ hasText: "درس مشترک این دسته" }).waitFor({ state: "hidden" });
      await p
        .getByLabel("صورت سؤال", { exact: true })
        .first()
        .fill("سؤال پذیرش Word " + Date.now());
      for (const width of [1440, 1024, 390]) {
        await p.setViewportSize({ width, height: 1000 });
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await p.screenshot({
          path: `${dir}/review-${width}.png`,
          fullPage: true,
        });
      }
      await p
        .getByLabel(
          "تمام سؤال‌ها، تصاویر و هشدارهای استخراج را با فایل اصلی بررسی کردم.",
        )
        .check();
      const saved = p.waitForResponse(
        (r) =>
          r.url().endsWith("/batches/" + batch.id) &&
          r.request().method() === "PUT",
      );
      await p
        .getByRole("button", { name: "ذخیرهٔ بازبینی", exact: true })
        .click();
      const save = await saved;
      assert.equal(save.status(), 200, await save.text());
      const edited = await save.json();
      await p.reload();
      await p.getByRole("button", { name: "بازخوانی دسته از نشانی صفحه" }).click();
      await p.getByRole("alert").filter({ hasText: "درس مشترک این دسته" }).waitFor({ state: "hidden" });
      assert.equal(await p.getByRole("button", { name: "ثبت نهایی در بانک سؤال" }).isEnabled(), true);
      const confirmed = p.waitForResponse((r) => r.url().endsWith("/confirm"));
      await p.getByRole("button", { name: "ثبت نهایی در بانک سؤال" }).click();
      const cr = await confirmed;
      assert.equal(cr.status(), 200, await cr.text());
      const result = await cr.json();
      assert.equal(result.questionIds.length, 10);
      await p.getByRole("heading", { name: "۱۰ سؤال ثبت شد" }).waitFor();
      const retry = await p.request.post(
        "/api/centers/school/question-word/batches/" + batch.id + "/confirm",
        { data: { expectedRevision: edited.revision } },
      );
      assert.equal(retry.status(), 200);
      assert.deepEqual((await retry.json()).questionIds, result.questionIds);
      const download = p.waitForEvent("download");
      await p
        .getByRole("button", { name: "نسخهٔ دانش‌آموز", exact: true })
        .first()
        .click();
      const file = await download;
      await file.saveAs(dir + "/candidate-api.docx");
      await p.reload();
      await p
        .getByRole("button", { name: "بازخوانی دسته از نشانی صفحه" })
        .click();
      await p.getByRole("heading", { name: "۱۰ سؤال ثبت شد" }).waitFor();
      const first = await p.request.get(
        "/api/centers/school/questions/" + result.questionIds[0],
      );
      const v = await first.json();
      assert.ok(v.content.reference?.imageId);
      const second = await (
        await p.request.get(
          "/api/centers/school/questions/" + result.questionIds[1],
        )
      ).json();
      assert.equal(v.content.reference.id, second.content.reference.id);
      assert.deepEqual(errors, []);
      await fs.writeFile(
        dir + "/browser-result.json",
        JSON.stringify(
          {
            batch: batch.id,
            questions: result.questionIds,
            viewport: [1440, 1024, 390],
            errors,
          },
          null,
          2,
        ),
      );
    } finally {
      await b.close();
    }
  },
);
