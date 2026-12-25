import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
const kinds = [
  "single_choice",
  "multiple_choice",
  "true_false",
  "true_false_set",
  "fill_blanks",
  "short_answer",
  "essay",
  "file",
  "artwork",
  "matching",
];
async function login(page: Page, user: string) {
  await page.goto("/login/school");
  await page.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await page.waitForURL("**/workspace/school");
}
// This test creates versions and must only target an explicitly isolated system.
test(
  "تألیف و بازخوانی ده نوع سؤال در محیط مستقل",
  { timeout: 300000 },
  async () => {
    assert.equal(
      process.env.AREZO_QUESTION_TEST_WRITES,
      "isolated",
      "requires explicit isolated database authorization",
    );
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL && !["3000", ""].includes(new URL(baseURL).port));
    const dir = "/tmp/arezo-question-formats";
    await fs.mkdir(dir, { recursive: true });
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN,
    });
    const errors: string[] = [],
      saved: { kind: string; id: string }[] = [];
    try {
      const page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      page.on("pageerror", (e) => errors.push(e.message));
      await login(page, "manager");
      for (const kind of kinds) {
        await page.goto("/workspace/school/questions/new");
        await page.getByLabel("نوع سؤال", { exact: true }).selectOption(kind);
        await page
          .getByLabel("متن سؤال", { exact: true })
          .fill("پذیرش مرورگر " + kind + " " + Date.now());
        await page.getByLabel("مهارت", { exact: true }).fill("تحلیل و مقایسه");
        await page.getByRole("button", { name: /^درس / }).click();
        await page.locator(".record-picker-options button").first().click();
        if (["single_choice", "multiple_choice"].includes(kind)) {
          const options = page.getByRole("textbox", { name: /^متن گزینهٔ/ });
          for (let i = 0; i < (await options.count()); i++)
            await options.nth(i).fill("گزینه " + (i + 1));
          await page.getByLabel("گزینهٔ صحیح ۲", { exact: true }).check();
          if (kind === "multiple_choice")
            await page.getByLabel("گزینهٔ صحیح ۳", { exact: true }).check();
        } else if (kind.startsWith("true_false")) {
          const parts = page.getByRole("textbox", { name: /^متن گزارهٔ/ });
          for (let i = 0; i < (await parts.count()); i++) {
            await parts.nth(i).fill("گزاره " + (i + 1));
            await page
              .getByLabel("کلید گزارهٔ " + (i + 1).toLocaleString("fa"), {
                exact: true,
              })
              .selectOption(i ? "true" : "false");
          }
        } else if (["fill_blanks", "short_answer"].includes(kind)) {
          const parts = page.getByRole("textbox", { name: /^عنوان جزء/ });
          for (let i = 0; i < (await parts.count()); i++) {
            await parts.nth(i).fill("جزء " + (i + 1));
            await page
              .getByRole("textbox", {
                name: new RegExp(
                  "^پاسخ‌های پذیرفته‌شدهٔ جزء " + (i + 1).toLocaleString("fa"),
                ),
              })
              .fill("PRIVATE ANSWER\nمعادل مجاز");
          }
        } else if (["essay", "file", "artwork"].includes(kind)) {
          await page
            .getByLabel("عنوان معیار ۱", { exact: true })
            .fill("روش و خلاقیت");
          await page
            .getByLabel("راهنمای خصوصی معیار ۱", { exact: true })
            .fill("PRIVATE GUIDE");
          await page
            .getByLabel("پاسخ نمونهٔ خصوصی", { exact: true })
            .fill("PRIVATE MODEL");
        } else {
          const options = page.getByRole("textbox", { name: /^گزینهٔ تطبیق/ });
          for (let i = 0; i < (await options.count()); i++)
            await options.nth(i).fill("پاسخ " + (i + 1));
          const parts = page.getByRole("textbox", { name: /^عبارت تطبیق/ });
          for (let i = 0; i < (await parts.count()); i++) {
            await parts.nth(i).fill("عبارت " + (i + 1));
            await page
              .getByLabel("پاسخ درست عبارت " + (i + 1).toLocaleString("fa"), {
                exact: true,
              })
              .selectOption("option-" + (i + 1));
          }
        }
        if (kind === "single_choice") {
          await page
            .getByLabel("نوع سؤال", { exact: true })
            .selectOption("essay");
          await page
            .getByLabel("نوع سؤال", { exact: true })
            .selectOption("single_choice");
          assert.equal(
            await page
              .getByRole("textbox", { name: "متن گزینهٔ ۱", exact: true })
              .inputValue(),
            "گزینه 1",
          );
          assert.ok(
            await page.getByLabel("گزینهٔ صحیح ۲", { exact: true }).isChecked(),
          );
        }
        if (kind === "true_false_set") {
          await page.getByLabel("بارم جزء ۱", { exact: true }).fill("۰٫۷");
          await page
            .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
            .click();
          await page
            .getByText(
              "جمع بارم اجزا یا معیارهای روبریک باید دقیقاً برابر بارم کل سؤال باشد.",
              { exact: true },
            )
            .waitFor();
          await page.getByLabel("بارم جزء ۱", { exact: true }).fill("۰٫۵");
        }
        for (const width of [1440, 1024, 390]) {
          await page.setViewportSize({ width, height: 1000 });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
            `${kind}/${width}: overflow`,
          );
          if (width === 390)
            await page.screenshot({
              path: `${dir}/${kind}-mobile.png`,
              fullPage: true,
            });
        }
        await page
          .getByRole("button", { name: "پیش‌نمایش", exact: true })
          .click();
        const preview = page.getByRole("region", {
          name: "پیش‌نمایش صورت سؤال",
          exact: true,
        });
        await preview.waitFor();
        assert.ok(!(await preview.innerText()).includes("PRIVATE"));
        await page.screenshot({
          path: `${dir}/${kind}-preview.png`,
          fullPage: true,
        });
        await page
          .getByRole("button", { name: "ویرایش سؤال", exact: true })
          .click();
        if (kind === "essay") {
          const block = async (route: import("playwright-core").Route) =>
            route.fulfill({
              status: 422,
              contentType: "application/json",
              body: JSON.stringify({ message: "خطای آزمایشی ذخیره" }),
            });
          await page.route("**/api/centers/school/questions", block);
          await page
            .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
            .click();
          await page.getByText("خطای آزمایشی ذخیره", { exact: true }).waitFor();
          assert.equal(
            await page
              .getByLabel("راهنمای خصوصی معیار ۱", { exact: true })
              .inputValue(),
            "PRIVATE GUIDE",
          );
          assert.equal(
            await page
              .getByLabel("پاسخ نمونهٔ خصوصی", { exact: true })
              .inputValue(),
            "PRIVATE MODEL",
          );
          await page.unroute("**/api/centers/school/questions", block);
        }
        const responseReady = page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/centers/school/questions") &&
            r.request().method() === "POST",
        );
        await page
          .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
          .click();
        const response = await responseReady;
        assert.equal(response.status(), 200, await response.text());
        const result = await response.json();
        assert.equal(result.content.kind, kind);
        assert.ok(result.structuredKey);
        saved.push({ kind, id: result.id });
        await page.waitForURL("**/questions/" + result.id);
        await page.reload();
        assert.equal(
          await page.getByLabel("نوع سؤال", { exact: true }).inputValue(),
          kind,
        );
        // A real update appends a version and preserves version one.
        await page
          .getByLabel("متن سؤال", { exact: true })
          .fill(result.content.prompt + " ویرایش");
        const updatedReady = page.waitForResponse(
          (r) =>
            r.url().endsWith("/questions/" + result.id) &&
            r.request().method() === "PUT",
        );
        await page
          .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
          .click();
        const updatedResponse = await updatedReady;
        assert.equal(
          updatedResponse.status(),
          200,
          await updatedResponse.text(),
        );
        const updated = await updatedResponse.json();
        assert.equal(updated.version, 2);
        const old = await page.request.get(
          `/api/centers/school/questions/${result.id}?version=1`,
        );
        assert.equal((await old.json()).content.prompt, result.content.prompt);
        const shared = await page.request.post(
          "/api/centers/school/questions/" + result.id + "/sharing",
          { data: { requestId: crypto.randomUUID(), expectedVersion: updated.version, expectedRevision: updated.sharingRevision, public: true } },
        );
        assert.equal(shared.status(), 200, await shared.text());
      }
      await page.goto("/workspace/school/questions?kind=multiple_choice");
      assert.equal(
        await page.getByLabel("نوع سؤال در بانک", { exact: true }).inputValue(),
        "multiple_choice",
      );
      assert.ok((await page.locator(".question-bank-list > li").count()) > 0);
      for (const width of [1440, 1024, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          `list/${width}: overflow`,
        );
      }
      await page
        .getByLabel("جست‌وجوی سؤال", { exact: true })
        .fill("NO_MATCH_" + Date.now());
      await page.getByRole("button", { name: "جست‌وجو", exact: true }).click();
      await page
        .getByRole("heading", { name: "سؤالی مطابق فیلتر پیدا نشد", exact: true })
        .waitFor();
      assert.equal(
        new URL(page.url()).searchParams.get("kind"),
        "multiple_choice",
      );
      await page.screenshot({
        path: `${dir}/bank-empty-filter.png`,
        fullPage: true,
      });
      const viewer = await browser.newPage({
        baseURL,
        viewport: { width: 390, height: 844 },
      });
      viewer.on("pageerror", (e) => errors.push(e.message));
      await login(viewer, "format.viewer");
      for (const item of saved) {
        const r = await viewer.request.get(
          `/api/centers/school/questions/${item.id}`,
        );
        assert.equal(r.status(), 200);
        const value = await r.json();
        assert.equal(value.structuredKey, undefined);
        assert.equal(value.key, undefined);
        assert.equal(value.canEdit, false);
        assert.ok(!JSON.stringify(value).includes("PRIVATE"));
        await viewer.goto(`/workspace/school/questions/${item.id}`);
        await viewer
          .getByRole("region", { name: "پیش‌نمایش صورت سؤال" })
          .waitFor();
        assert.equal(
          await viewer
            .getByText("کلید و راهنمای تصحیح", { exact: true })
            .count(),
          0,
        );
        assert.ok(
          !(await viewer
            .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
            .count()),
        );
      }
      assert.deepEqual(errors, []);
      await fs.writeFile(
        `${dir}/result.json`,
        JSON.stringify(
          {
            saved,
            realVersions: saved.length * 2,
            responsive: true,
            privatePreview: true,
            viewerScope: true,
            failedSavePreservesDraft: true,
            partPointsValidation: true,
            kindSwitchPreservesDraft: true,
            errors,
          },
          null,
          2,
        ),
      );
    } finally {
      await browser.close();
    }
  },
);
