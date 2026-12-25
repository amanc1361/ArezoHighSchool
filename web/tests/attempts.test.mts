import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";

test(
  "candidate answers: ten types, lost acknowledgement, offline recovery, two tabs and receipt",
  { timeout: 240000 },
  async () => {
    assert.equal(process.env.AREZO_ATTEMPT_TEST_WRITES, "isolated");
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL && new URL(baseURL).port === "3101");
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN,
      }),
      dir = "/tmp/arezo-attempt-acceptance";
    await fs.mkdir(dir, { recursive: true });
    const errors: string[] = [];
    async function login(p: Page, user: string) {
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto("/login/school");
      await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);
      await p.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
      await p.getByRole("button", { name: "ورود", exact: true }).click();
      await p.waitForURL("**/workspace/school");
    }
    try {
      const manager = await browser.newPage({ baseURL });
      await login(manager, "manager");
      const refs = await educationReferences(manager.request);
      const fixtures = JSON.parse(
        await fs.readFile(
          new URL(
            "../../backend/internal/questions/testdata/formats.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const title = "پذیرش پاسخ‌برگ " + randomUUID().slice(0, 8),
        questions: { id: string; version: number }[] = [];
      for (const f of fixtures) {
        const r = await manager.request.post("/api/centers/school/questions", {
          data: {
            requestId: randomUUID(),
            expectedVersion: 0,
            content: {
              kind: f.kind,
              formatVersion: 1,
              body: f.body,
              prompt: "صورت سؤال " + f.kind,
              choices: [],
              imageId: "",
              alt: "",
              courseId: refs.course.id,
              topicId: refs.topic.id,
              subject: "",
              topic: "",
              skill: title,
              source: "پذیرش",
              difficulty: "medium",
              points100: 100,
              fixedOptions: false,
            },
            structuredKey: f.key,
          },
        });
        assert.equal(r.status(), 200, await r.text());
        const q = await r.json();
        questions.push({ id: q.id, version: q.version });
      }
      function local(d: Date) {
        const ps = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Tehran",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).formatToParts(d);
        const v = (type: string) => ps.find((p) => p.type === type)?.value;
        return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;
      }
      const r = await manager.request.post("/api/centers/school/exams", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          content: {
            title,
            instructions: "پاسخ خود را پیش از تحویل ذخیره کنید.",
            opensLocal: local(new Date(Date.now() - 3600000)),
            closesLocal: local(new Date(Date.now() + 7200000)),
            minutes: 30,
            groups: [],
            users: ["sara"],
            questions,
            rules: {
              attempts: 2,
              shuffleQuestions: false,
              shuffleOptions: true,
              backtracking: true,
              resultMode: "manual",
              resultLocal: "",
              exceptions: [],
            },
          },
        },
      });
      assert.equal(r.status(), 200, await r.text());
      const draft = await r.json();
      const pub = await manager.request.post(
        `/api/centers/school/exams/${draft.id}/publish`,
        { data: { revision: draft.revision } },
      );
      assert.equal(pub.status(), 200, await pub.text());
      const context = await browser.newContext({
          baseURL,
          viewport: { width: 1440, height: 1000 },
        }),
        p = await context.newPage();
      await login(p, "sara");
      await p.goto("/workspace/school/exams?q=" + encodeURIComponent(title));
      await p.getByRole("link", { name: "ورود به آزمون " + title, exact: true }).click();
      await p.getByRole("button", { name: "شروع آزمون", exact: true }).click();
      await p.waitForURL("**/attempts/*");
      const id = p.url().split("/").at(-1)!,
        api = `/api/centers/school/attempts/${id}`;
      const privateRoute = await p.request.get(
        `/api/centers/school/exams/${draft.id}`,
      );
      assert.equal(privateRoute.status(), 403);
      let dropped = false;
      await p.route("**/api/centers/school/attempts/" + id, async (route) => {
        if (route.request().method() === "PUT" && !dropped) {
          dropped = true;
          const ack = await route.fetch();
          assert.equal(ack.status(), 200);
          await route.abort("failed");
        } else await route.continue();
      });
      await p.getByRole("radio", { name: "ب", exact: true }).check();
      await p.getByRole("button", { name: "فقط ذخیرهٔ پاسخ", exact: true }).click();
      await p
        .getByRole("button", { name: "پیگیری ذخیره", exact: true })
        .waitFor();
      await p.reload();
      await p
        .getByRole("button", { name: "پیگیری ذخیره", exact: true })
        .click();
      await p
        .getByRole("status")
        .filter({ hasText: "پاسخ ذخیره شد." })
        .waitFor();
      await p.unroute("**/api/centers/school/attempts/" + id);
      const save = async (name = "فقط ذخیرهٔ پاسخ") => {
        const wait = p.waitForResponse(
          (r) => r.url().endsWith(api) && r.request().method() === "PUT",
        );
        await p.getByRole("button", { name, exact: true }).click();
        const r = await wait;
        assert.equal(r.status(), 200, await r.text());
        await p
          .getByRole("button", { name: "فقط ذخیرهٔ پاسخ", exact: true })
          .waitFor({ state: "visible" });
        await p
          .getByRole("status")
          .filter({ hasText: "پاسخ ذخیره شد." })
          .waitFor();
      };
      await save("ذخیره و سؤال بعدی");
      await p.getByRole("checkbox", { name: "الف", exact: true }).check();
      await context.setOffline(true);
      await p.getByRole("button", { name: "فقط ذخیرهٔ پاسخ", exact: true }).click();
      await p
        .getByRole("button", { name: "پیگیری ذخیره", exact: true })
        .waitFor();
      await context.setOffline(false);
      await p.reload();
      await p
        .getByRole("button", { name: "پیگیری ذخیره", exact: true })
        .click();
      await p
        .getByRole("status")
        .filter({ hasText: "پاسخ ذخیره شد." })
        .waitFor();
      const tab = await context.newPage();
      await tab.goto(p.url());
      await p.getByRole("checkbox", { name: "ب", exact: true }).check();
      await save();
      await tab.getByRole("checkbox", { name: "الف", exact: true }).uncheck();
      const conflict = tab.waitForResponse(
        (r) => r.url().endsWith(api) && r.request().method() === "PUT",
      );
      await tab
        .getByRole("button", { name: "فقط ذخیرهٔ پاسخ", exact: true })
        .click();
      assert.equal((await conflict).status(), 409);
      assert.equal(
        await tab
          .getByRole("checkbox", { name: "الف", exact: true })
          .isChecked(),
        false,
      );
      await tab
        .getByRole("checkbox", {
          name: "از پاسخ تأییدنشدهٔ این پنجره صرف‌نظر می‌کنم.",
        })
        .check();
      await tab
        .getByRole("button", { name: "بازخوانی وضعیت ثبت‌شده", exact: true })
        .click();
      await tab
        .getByRole("status")
        .filter({ hasText: "وضعیت ثبت‌شده از سرور" })
        .waitFor();
      assert.equal(
        await tab.getByRole("checkbox", { name: "ب", exact: true }).isChecked(),
        true,
      );
      await tab.close();
      await save("ذخیره و سؤال بعدی");
      await p.getByRole("radio", { name: "نادرست", exact: true }).check();
      await save("ذخیره و سؤال بعدی");
      await p
        .getByRole("group", { name: "گزارهٔ اول", exact: true })
        .getByRole("radio", { name: "درست", exact: true })
        .check();
      await p
        .getByRole("group", { name: "گزارهٔ دوم", exact: true })
        .getByRole("radio", { name: "نادرست", exact: true })
        .check();
      await save("ذخیره و سؤال بعدی");
      await p.getByLabel("جزء اول", { exact: true }).fill("پاسخ هنرجو");
      await p.getByLabel("جزء دوم", { exact: true }).fill("۱۲");
      await save("ذخیره و سؤال بعدی");
      await p.getByLabel("پاسخ کوتاه", { exact: true }).fill("نمونهٔ پاسخ");
      await save("ذخیره و سؤال بعدی");
      await p
        .getByLabel("پاسخ متنی", { exact: true })
        .fill("توضیح روش اجرای اثر هنری");
      await save("ذخیره و سؤال بعدی");
      for (let i = 0; i < 2; i++) {
        await p
          .getByLabel("انتخاب فایل پاسخ", { exact: true })
          .setInputFiles({
            name: "اثر.png",
            mimeType: "image/png",
            buffer: await fs.readFile(
              new URL("./fixtures/question.png", import.meta.url),
            ),
          });
        await p
          .getByRole("button", {
            name: "بارگذاری فایل انتخاب‌شده",
            exact: true,
          })
          .click();
        await p
          .getByRole("status")
          .filter({ hasText: "فایل بارگذاری شد" })
          .waitFor();
        await p
          .getByRole("checkbox", { name: "اثر.png", exact: true })
          .waitFor();
        assert.equal(
          await p
            .getByRole("checkbox", { name: "اثر.png", exact: true })
            .isChecked(),
          true,
        );
        await save("ذخیره و سؤال بعدی");
      }
      await p.getByLabel("عبارت اول", { exact: true }).selectOption("y");
      await p.getByLabel("عبارت دوم", { exact: true }).selectOption("x");
      await save();
      for (const width of [1440, 1024, 390]) {
        await p.setViewportSize({ width, height: 1000 });
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await p.screenshot({
          path: `${dir}/answer-${width}.png`,
          fullPage: true,
        });
      }
      const state = await (await p.request.get(api)).json();
      assert.equal(Object.keys(state.answers).length, 10);
      assert.ok(!JSON.stringify(state).includes("PRIVATE"));
      assert.equal(state.files.length, 2);
      await p.getByRole("button", { name: "بررسی پاسخ‌ها و تحویل آزمون", exact: true }).click();
      await p
        .getByRole("checkbox", {
          name: "پاسخ‌های ذخیره‌شده را بررسی کردم و آزمون را تحویل می‌دهم.",
        })
        .check();
      await p
        .getByRole("button", { name: "تأیید و تحویل نهایی", exact: true })
        .click();
      await p
        .getByRole("heading", { name: "آزمون شما تحویل شد", exact: true })
        .waitFor();
      await p.screenshot({ path: dir + "/receipt-390.png", fullPage: true });
      const receipt = await (await p.request.get(api)).json();
      assert.ok(receipt.receipt.id);
      const repeat = await p.request.post(api + "/submit", {
        data: { revision: 1 },
      });
      assert.equal(repeat.status(), 200);
      assert.equal((await repeat.json()).receipt.id, receipt.receipt.id);
      await p.reload();
      await p
        .getByRole("heading", { name: "آزمون شما تحویل شد", exact: true })
        .waitFor();
      assert.deepEqual(errors, []);
      await fs.writeFile(
        dir + "/result.json",
        JSON.stringify(
          {
            exam: draft.id,
            attempt: id,
            receipt: receipt.receipt,
            answers: Object.keys(receipt.answers).length,
            errors,
          },
          null,
          2,
        ),
      );
    } catch (e) {
      const pages = browser.contexts().flatMap((c) => c.pages());
      await pages
        .at(-1)
        ?.screenshot({ path: dir + "/failure.png", fullPage: true });
      throw e;
    } finally {
      await browser.close();
    }
  },
);
