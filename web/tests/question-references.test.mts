import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1kAAAAASUVORK5CYII=",
  "base64",
);
async function login(p: Page, user: string) {
  await p.goto("/login/school");
  await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await p.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await p.getByRole("button", { name: "ورود", exact: true }).click();
  await p.waitForURL("**/workspace/school");
}
test(
  "مرجع مشترک نسخه‌دار با دو سؤال و حفظ تصویر تاریخی",
  { timeout: 180000 },
  async () => {
    assert.equal(process.env.AREZO_REFERENCE_TEST_WRITES, "isolated");
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL && !["3000", ""].includes(new URL(baseURL).port));
    const dir = "/tmp/arezo-shared-references";
    await fs.mkdir(dir, { recursive: true });
    const b = await chromium.launch({ executablePath: process.env.CHROME_BIN });
    const errors: string[] = [];
    try {
      const p = await b.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      p.on("pageerror", (e) => errors.push(e.message));
      await login(p, "manager");
      const title = "مرجع مشترک پذیرش " + Date.now();
      await p.goto("/workspace/school/questions/references/new");
      await p.getByLabel("عنوان مرجع", { exact: true }).fill(title);
      await p.getByLabel("متن مرجع", { exact: true }).fill("متن مرجع نسخه اول");
      await p.getByLabel("تصویر مرجع", { exact: true }).setInputFiles({
        name: "shared.png",
        mimeType: "image/png",
        buffer: png,
      });
      await p.getByLabel("توضیح تصویر مرجع", { exact: true }).fill("نقطهٔ مرجع");
      await p.getByLabel("منبع مرجع", { exact: true }).fill("منبع مشترک");
      for (const width of [1440, 1024, 390]) {
        await p.setViewportSize({ width, height: 1000 });
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await p.screenshot({
          path: `${dir}/reference-${width}.png`,
          fullPage: true,
        });
      }
      const refResponse = p.waitForResponse(
        (r) =>
          r.url().endsWith("/questions/references") &&
          r.request().method() === "POST",
      );
      await p
        .getByRole("button", { name: "ذخیرهٔ نسخهٔ مرجع", exact: true })
        .click();
      const r = await refResponse;
      assert.equal(r.status(), 200, await r.text());
      const ref = await r.json();
      await p.waitForURL("**/references/" + ref.id);
      const questions: any[] = [];
      for (let n = 1; n <= 2; n++) {
        await p.goto("/workspace/school/questions/new");
        await p.getByLabel("متن سؤال", { exact: true }).fill("سؤال مرجع " + n);
        await p.getByLabel("مهارت", { exact: true }).fill("مقایسه");
        await p.getByRole("button", { name: /^درس / }).click();
        await p.locator(".record-picker-options button").first().click();
        const options = p.getByRole("textbox", { name: /^متن گزینهٔ/ });
        for (let i = 0; i < (await options.count()); i++)
          await options.nth(i).fill("گزینه " + i);
        await p.getByLabel("گزینهٔ صحیح ۲", { exact: true }).check();
        await p.locator(".question-extras > summary").filter({ hasText: "تصویر و مرجع سؤال" }).click();
        await p.getByRole("button", { name: /^مرجع مشترک سؤال / }).click();
        await p
          .getByLabel("جست‌وجوی مرجع مشترک سؤال", { exact: true })
          .fill(title);
        await p.locator(".record-picker-options button").first().click();
        const ready = p.waitForResponse(
          (r) =>
            r.url().endsWith("/questions") && r.request().method() === "POST",
        );
        await p
          .getByRole("button", { name: "ذخیرهٔ نسخه", exact: true })
          .click();
        const response = await ready;
        assert.equal(response.status(), 200, await response.text());
        const q = await response.json();
        assert.equal(q.content.reference.version, 1);
        questions.push(q);
        await p.waitForURL("**/questions/" + q.id);
      }
      await p.goto("/workspace/school/questions/references/" + ref.id);
      await p.getByLabel("متن مرجع", { exact: true }).fill("متن مرجع نسخه دوم");
      const updateReady = p.waitForResponse(
        (r) =>
          r.url().endsWith("/references/" + ref.id) &&
          r.request().method() === "PUT",
      );
      await p
        .getByRole("button", { name: "ذخیرهٔ نسخهٔ مرجع", exact: true })
        .click();
      assert.equal((await (await updateReady).json()).version, 2);
      for (const q of questions) {
        const response = await p.request.get(
          "/api/centers/school/questions/" + q.id,
        );
        assert.equal(
          (await response.json()).content.reference.text,
          "متن مرجع نسخه اول",
        );
      }
      await p.goto("/workspace/school/questions/" + questions[0].id);
      await p.locator(".question-extras > summary").filter({ hasText: "تصویر و مرجع سؤال" }).click();
      await p.getByRole("button", { name: /^مرجع مشترک سؤال / }).click();
      await p
        .getByLabel("جست‌وجوی مرجع مشترک سؤال", { exact: true })
        .fill(title);
      await p.locator(".record-picker-options button").first().click();
      const questionUpdate = p.waitForResponse(
        (r) =>
          r.url().endsWith("/questions/" + questions[0].id) &&
          r.request().method() === "PUT",
      );
      await p.getByRole("button", { name: "ذخیرهٔ نسخه", exact: true }).click();
      const v2 = await (await questionUpdate).json();
      assert.equal(v2.content.reference.version, 2);
      await p.goto(`/workspace/school/questions/${questions[0].id}?version=1`);
      await p
        .getByRole("region", { name: "مرجع مشترک سؤال", exact: true })
        .getByText("متن مرجع نسخه اول", { exact: true })
        .waitFor();
      await p.waitForFunction(() => {
        const image = document.querySelector<HTMLImageElement>(
          ".question-shared-reference img",
        );
        return !!image?.naturalWidth;
      });
      await p
        .getByRole("button", {
          name: "بزرگ‌نمایی تصویر مرجع مشترک",
          exact: true,
        })
        .click();
      await p.getByRole("dialog").waitFor();
      await p.keyboard.press("Escape");
      assert.equal(await p.getByRole("dialog").isVisible(), false);
      await p.screenshot({
        path: dir + "/historical-question.png",
        fullPage: true,
      });
      const oldImage = await p.request.get(
        "/api/centers/school/questions/images/" + ref.imageId,
      );
      assert.equal(oldImage.status(), 200);
      // Delete/recover through the real guarded preview/token API.
      for (const action of ["delete", "restore"]) {
        const preview = await p.request.get(
          `/api/centers/school/deletions/question-references/${ref.id}?action=${action}`,
        );
        assert.equal(preview.status(), 200);
        const data = await preview.json();
        assert.equal(data.allowed, true);
        const endpoint = `/api/centers/school/deletions/question-references/${ref.id}`;
        const result =
          action === "delete"
            ? await p.request.delete(endpoint, {
                data: { requestId: crypto.randomUUID(), token: data.token },
              })
            : await p.request.post(endpoint + "/restore", {
                data: { requestId: crypto.randomUUID(), token: data.token },
              });
        assert.equal(result.status(), 200, await result.text());
        if (action === "delete") {
          const missing = await p.request.get(
            `/api/centers/school/questions/references/${ref.id}`,
          );
          assert.equal(missing.status(), 404);
          const image = await p.request.get(
            "/api/centers/school/questions/images/" + ref.imageId,
          );
          assert.equal(image.status(), 200);
          const old = await p.request.get(
            "/api/centers/school/questions/" + questions[1].id,
          );
          assert.equal((await old.json()).content.reference.version, 1);
        }
      }
      const viewer = await b.newPage({
        baseURL,
        viewport: { width: 390, height: 844 },
      });
      await login(viewer, "reference.viewer");
      const referenceURL = `/api/centers/school/questions/references/${ref.id}`;
      assert.equal((await viewer.request.get(referenceURL)).status(), 404);
      const shared = await p.request.post(
        "/api/centers/school/questions/" + questions[0].id + "/sharing",
        { data: { requestId: crypto.randomUUID(), expectedVersion: v2.version, expectedRevision: v2.sharingRevision, public: true } },
      );
      assert.equal(shared.status(), 200, await shared.text());
      const v = await viewer.request.get(
        `/api/centers/school/questions/references/${ref.id}`,
      );
      assert.equal(v.status(), 200);
      assert.equal((await v.json()).canEdit, false);
      await viewer.goto(`/workspace/school/questions/references/${ref.id}`);
      await viewer
        .getByRole("region", { name: "مرجع مشترک سؤال", exact: true })
        .waitFor();
      assert.equal(
        await viewer
          .getByRole("button", { name: "ذخیرهٔ نسخهٔ مرجع", exact: true })
          .count(),
        0,
      );
      const denied = await viewer.request.post(
        "/api/centers/school/questions/references",
        {
          data: {
            requestId: crypto.randomUUID(),
            expectedVersion: 0,
            value: {
              title: "بدون مجوز",
              text: "متن",
              imageId: "",
              alt: "",
              source: "",
            },
          },
        },
      );
      assert.equal(denied.status(), 403);
      assert.deepEqual(errors, []);
      await fs.writeFile(
        dir + "/result.json",
        JSON.stringify(
          {
            reference: ref.id,
            questions: questions.map((q) => q.id),
            sharedVersionFrozen: true,
            explicitUpgrade: true,
            historicalImage: true,
            deleteRestore: true,
            viewerScope: true,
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
