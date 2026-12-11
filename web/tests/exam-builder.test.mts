import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { chromium } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";
test(
  "six-step exam builder with grouped mixed allocation, incomplete drafts, policies and copy",
  { timeout: 180000 },
  async () => {
    assert.equal(process.env.AREZO_BUILDER_TEST_WRITES, "isolated");
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL && new URL(baseURL).port === "3101");
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN,
    });
    const dir = "/tmp/arezo-exam-builder";
    await fs.mkdir(dir, { recursive: true });
    try {
      const p = await browser.newPage({
          baseURL,
          viewport: { width: 1440, height: 1000 },
        }),
        errors: string[] = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto("/login/school");
      await p.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await p.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
      await p.getByRole("button", { name: "ورود", exact: true }).click();
      await p.waitForURL("**/workspace/school");
      const refs = await educationReferences(p.request);
      const tag = "فرم پذیرش " + randomUUID();
      const fixtures = JSON.parse(
        await fs.readFile(
          new URL(
            "../../backend/internal/questions/testdata/formats.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const rr = await p.request.post(
        "/api/centers/school/questions/references",
        {
          data: {
            requestId: randomUUID(),
            expectedVersion: 0,
            value: {
              title: tag,
              text: "مرجع مشترک دو سؤال",
              imageId: "",
              alt: "",
              source: "پذیرش",
            },
          },
        },
      );
      assert.equal(rr.status(), 200, await rr.text());
      const reference = await rr.json();
      for (const [i, f] of fixtures.entries()) {
        const response = await p.request.post("/api/centers/school/questions", {
          data: {
            requestId: randomUUID(),
            expectedVersion: 0,
            content: {
              kind: f.kind,
              formatVersion: 1,
              body: f.body,
              prompt: tag + " " + f.kind,
              choices: [],
              imageId: "",
              alt: "",
              courseId: refs.course.id,
              topicId: refs.topic.id,
              subject: "",
              topic: "",
              skill: tag,
              source: "پذیرش",
              difficulty: "medium",
              points100: 100,
              fixedOptions: false,
              ...(i < 2 ? { reference: { id: reference.id, version: 1 } } : {}),
            },
            structuredKey: f.key,
          },
        });
        assert.equal(response.status(), 200, await response.text());
      }
      await p.goto("/workspace/school/exams/new");
      const emptySave = p.waitForResponse(
        (r) => r.url().endsWith("/exams") && r.request().method() === "POST",
      );
      await p
        .getByRole("button", { name: "ذخیره و پیش‌نمایش", exact: true })
        .click();
      const empty = await emptySave;
      assert.equal(empty.status(), 200, await empty.text());
      const draft = await empty.json();
      assert.equal(draft.canPublish, false);
      await p.waitForURL("**/exams/" + draft.id);
      const title = tag;
      await p
        .getByRole("button", { name: "۱. مشخصات و مخاطبان", exact: true })
        .click();
      await p.getByLabel("عنوان آزمون", { exact: true }).fill(title);
      const parts = new Intl.DateTimeFormat("en-u-ca-persian", {
        timeZone: "Asia/Tehran",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date(Date.now() + 86400000));
      const date = ["year", "month", "day"]
        .map((type) => parts.find((p) => p.type === type)?.value)
        .join("/");
      async function dateTime(label: string, clock: string) {
        await p.getByLabel(label + " — تاریخ شمسی", { exact: true }).fill(date);
        await p.getByLabel(label + " — ساعت", { exact: true }).fill(clock);
      }
      await dateTime("آغاز دسترسی", "09:00");
      await dateTime("پایان دسترسی", "11:00");
      await p.getByRole("button", { name: /^هنرجویان مشخص/ }).click();
      await p
        .getByLabel("جست‌وجوی هنرجویان مشخص", { exact: true })
        .fill("سارا");
      await p.getByRole("checkbox", { name: /سارا امینی/ }).check();
      await p
        .getByRole("button", { name: "۳. انتخاب سؤال", exact: true })
        .click();
      await p
        .getByLabel("جست‌وجوی سؤال", { exact: true })
        .fill(tag + " single_choice");
      await p
        .getByRole("checkbox", { name: new RegExp(tag + " single_choice") })
        .check();
      await p.getByRole("radio", { name: "ترکیبی", exact: true }).check();
      await p
        .getByRole("button", { name: "افزودن سهمیه", exact: true })
        .click();
      await p.getByLabel("مهارت سهمیه", { exact: true }).fill(tag);
      await p.getByLabel("تعداد سؤال", { exact: true }).fill("۹");
      async function generate() {
        const wait = p.waitForResponse((r) =>
          r.url().endsWith("/exams/assemble"),
        );
        await p
          .getByRole("button", { name: "محاسبهٔ انتخاب پیشنهادی", exact: true })
          .click();
        const r = await wait;
        assert.equal(r.status(), 200, await r.text());
        return r.json();
      }
      let proposal = await generate();
      assert.equal(proposal.feasible, false);
      assert.equal(proposal.rows[0].missing, 1);
      assert.equal(
        await p
          .getByRole("button", { name: "اعمال انتخاب پیشنهادی" })
          .isDisabled(),
        true,
      );
      await p.getByLabel("تعداد سؤال", { exact: true }).fill("۸");
      proposal = await generate();
      assert.equal(proposal.feasible, true);
      assert.equal(proposal.fixedCount, 2);
      assert.equal(proposal.questions.length, 10);
      await p.getByRole("button", { name: "اعمال انتخاب پیشنهادی" }).click();
      // Quota edits survive moving between steps and a subsequent save/reload.
      await p.getByRole("button", { name: "۲. بخش‌بندی", exact: true }).click();
      await p.getByRole("button", { name: "افزودن بخش", exact: true }).click();
      await p.getByLabel("عنوان بخش", { exact: true }).fill("بخش اول");
      await p
        .getByRole("button", { name: "اختصاص همهٔ سؤال‌ها به این بخش" })
        .click();
      await p
        .getByRole("button", { name: "۴. قوانین شرکت", exact: true })
        .click();
      await p.getByLabel("تعداد تلاش مجاز", { exact: true }).fill("۲");
      await p.getByLabel("ترتیب تصادفی سؤال‌ها با حفظ گروه مرجع و بخش").check();
      await p
        .getByLabel("ترتیب تصادفی گزینه‌ها، به‌جز سؤال‌های دارای ترتیب ثابت")
        .check();
      await p.getByLabel("اجازهٔ بازگشت به سؤال قبلی").uncheck();
      await p.getByRole("button", { name: /^افزودن استثنای فردی/ }).click();
      await p
        .getByLabel("جست‌وجوی افزودن استثنای فردی", { exact: true })
        .fill("سارا");
      await p
        .locator(".record-picker-options button")
        .filter({ hasText: "سارا" })
        .first()
        .click();
      await p.getByLabel("مدت فردی، دقیقه", { exact: true }).fill("۶۰");
      await dateTime("پایان دسترسی فردی", "12:00");
      await p
        .getByRole("button", { name: "۵. نمره و نتیجه", exact: true })
        .click();
      await p
        .getByLabel("روش نمره‌دهی", { exact: true })
        .selectOption("penalty");
      await p
        .getByLabel("مقدار کسر برای پاسخ غلط", { exact: true })
        .fill("۰٫۲۵");
      await p
        .getByLabel("انتشار نتیجه", { exact: true })
        .selectOption("scheduled");
      await dateTime("موعد انتشار نتیجه", "13:00");
      const savedWait = p.waitForResponse(
        (r) =>
          r.url().endsWith("/exams/" + draft.id) &&
          r.request().method() === "PUT",
      );
      await p
        .getByRole("button", { name: "ذخیره و پیش‌نمایش", exact: true })
        .click();
      const savedR = await savedWait;
      assert.equal(savedR.status(), 200, await savedR.text());
      const saved = await savedR.json();
      assert.equal(saved.questions.length, 10);
      assert.equal(saved.content.rules.exceptions[0].username, "sara");
      assert.equal(saved.scoring.wrong100, -25);
      assert.equal(saved.content.assemblyDraft.quotas[0].count, 8);
      await p.reload();
      await p
        .getByRole("button", { name: "۳. انتخاب سؤال", exact: true })
        .click();
      assert.equal(
        await p.getByLabel("تعداد سؤال", { exact: true }).inputValue(),
        "8",
      );
      await p
        .getByRole("button", { name: "۶. پیش‌نمایش انتشار", exact: true })
        .click();
      for (const width of [1440, 1024, 390]) {
        await p.setViewportSize({ width, height: 1000 });
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await p.screenshot({
          path: `${dir}/preview-${width}.png`,
          fullPage: true,
        });
      }
      await p.setViewportSize({ width: 1440, height: 1000 });
      await p
        .getByRole("button", { name: "انتشار آزمون", exact: true })
        .click();
      await p.getByLabel("زمان، مخاطبان و نسخهٔ سؤال‌ها را بررسی کردم.").check();
      const pubwait = p.waitForResponse((r) => r.url().endsWith("/publish"));
      await p
        .getByRole("button", { name: "تأیید و انتشار", exact: true })
        .click();
      const pubR = await pubwait;
      assert.equal(pubR.status(), 200, await pubR.text());
      const pub = await pubR.json();
      const cpwait = p.waitForResponse((r) => r.url().endsWith("/copy"));
      await p
        .getByRole("button", { name: "ساخت کپی در پیش‌نویس جدید" })
        .click();
      const cpR = await cpwait;
      assert.equal(cpR.status(), 200, await cpR.text());
      const copy = await cpR.json();
      await p.waitForURL("**/exams/" + copy.id);
      assert.equal(copy.publishedAt, "");
      assert.equal(copy.content.opensLocal, "");
      assert.equal(copy.questions.length, 10);
      assert.deepEqual(errors, []);
      await fs.writeFile(
        dir + "/browser-result.json",
        JSON.stringify(
          {
            source: pub.id,
            copy: copy.id,
            questions: pub.questions.length,
            errors,
          },
          null,
          2,
        ),
      );
    } catch (e) {
      await browser
        .contexts()[0]
        ?.pages()[0]
        ?.screenshot({ path: dir + "/failure.png", fullPage: true });
      throw e;
    } finally {
      await browser.close();
    }
  },
);
