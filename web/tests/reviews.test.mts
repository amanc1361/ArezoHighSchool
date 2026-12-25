import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";
test(
  "independent review, third-person resolution and versioned candidate appeal",
  { timeout: 240000 },
  async () => {
    assert.equal(process.env.AREZO_REVIEW_TEST_WRITES, "isolated");
    const dbURL = process.env.DATABASE_URL;
    assert.ok(dbURL);
    const db = new URL(dbURL);
    assert.equal(db.hostname, "127.0.0.1");
    assert.equal(db.port, "15439");
    assert.equal(db.pathname, "/arezo_builder");
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL && new URL(baseURL).port === "3101");
    const suffix = randomUUID(),
      reviewerA = "review-a-" + suffix,
      reviewerB = "review-b-" + suffix;
    for (const user of [reviewerA, reviewerB])
      execFileSync(
        "psql",
        [
          dbURL,
          "-v",
          "ON_ERROR_STOP=1",
          "-c",
          `INSERT INTO accounts(username,display_name,password_hash) VALUES('${user}','ارزیاب مستقل',crypt('Arezo-demo-1405',gen_salt('bf',10))); INSERT INTO memberships(account_id,center,role,grants) SELECT id,'school','teacher',ARRAY['answers.review'] FROM accounts WHERE username='${user}';`,
        ],
        { stdio: "pipe" },
      );
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN,
      }),
      dir = "/tmp/arezo-review-acceptance";
    await fs.mkdir(dir, { recursive: true });
    const errors: string[] = [];
    async function login(p: Page, user: string) {
      p.setDefaultTimeout(15000);
      p.setDefaultNavigationTimeout(20000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto("/login/school");
      await p.getByLabel("شماره موبایل یا نام کاربری").fill(user);
      await p.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
      await p.getByRole("button", { name: "ورود", exact: true }).click();
      await p.waitForURL("**/workspace/school");
    }
    try {
      const p = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      await login(p, "manager");
      const refs = await educationReferences(p.request),
        title = "پذیرش بازبینی " + randomUUID().slice(0, 8);
      const image = await p.request.post(
        "/api/centers/school/questions/images",
        {
          multipart: {
            image: {
              name: "criterion.png",
              mimeType: "image/png",
              buffer: await fs.readFile(
                new URL("./fixtures/question.png", import.meta.url),
              ),
            },
          },
        },
      );
      assert.equal(image.status(), 201);
      const imageID = (await image.json()).id;
      const q = await p.request.post("/api/centers/school/questions", {
        data: {
          requestId: randomUUID(),
          expectedVersion: 0,
          content: {
            kind: "essay",
            formatVersion: 1,
            body: { maxCharacters: 3000, maxFiles: 0 },
            prompt: "روش ساخت اثر را شرح دهید.",
            choices: [],
            imageId: imageID,
            alt: "تصویر معیار",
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
          structuredKey: {
            modelResponse: "PRIVATE MODEL",
            criteria: [
              { id: "p", title: "روش", points100: 100, guide: "PRIVATE GUIDE" },
            ],
          },
        },
      });
      assert.equal(q.status(), 200, await q.text());
      const question = await q.json();
      function local(d: Date) {
        const ps = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Tehran",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }).formatToParts(d),
          v = (type: string) => ps.find((p) => p.type === type)?.value;
        return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;
      }
      const r = await p.request.post("/api/centers/school/exams", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          content: {
            title,
            instructions: "پذیرش بازبینی",
            opensLocal: local(new Date(Date.now() - 3600000)),
            closesLocal: local(new Date(Date.now() + 7200000)),
            minutes: 30,
            groups: [],
            users: ["sara"],
            questions: [{ id: question.id, version: question.version }],
            rules: {
              attempts: 1,
              shuffleQuestions: false,
              shuffleOptions: false,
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
      assert.equal(
        (
          await p.request.post(
            `/api/centers/school/exams/${draft.id}/publish`,
            { data: { revision: draft.revision } },
          )
        ).status(),
        200,
      );
      const learner = await browser.newPage({
        baseURL,
        viewport: { width: 390, height: 1000 },
      });
      await login(learner, "sara");
      const started = await learner.request.post(
        `/api/centers/school/participation/${draft.id}/start`,
        { data: { requestId: randomUUID() } },
      );
      assert.equal(started.status(), 200);
      let attempt = await started.json();
      const attemptAPI = `/api/centers/school/attempts/${attempt.id}`;
      const saved = await learner.request.put(attemptAPI, {
        data: {
          requestId: randomUUID(),
          expectedRevision: attempt.revision,
          questionId: question.id,
          answer: { text: "توضیح مراحل ساخت اثر هنری", fileIds: [] },
        },
      });
      assert.equal(saved.status(), 200);
      attempt = await saved.json();
      assert.equal(
        (
          await learner.request.post(attemptAPI + "/submit", {
            data: { revision: attempt.revision },
          })
        ).status(),
        200,
      );
      await p.goto(`/workspace/school/marking?exam=${draft.id}`);
      await p
        .getByRole("link", { name: /^بررسی پاسخ‌برگ / })
        .click();
      await p.waitForURL("**/marking/*");
      const sheetID = p.url().split("/").at(-1)!,
        markAPI = `/api/centers/school/marking/${sheetID}`;
      await p.getByRole("textbox", { name: /روش.*از/ }).fill("۰٫۴۰");
      await p.getByText("افزودن بازخورد برای هنرجو").click();
      await p
        .getByLabel("بازخورد در کارنامه", { exact: true })
        .fill("ارزیابی اولیه");
      if (!await p.getByLabel("توضیح تکمیلی (اختیاری)").isVisible()) await p.getByText("دلیل ثبت در سابقه").click();
      await p
        .getByLabel("توضیح تکمیلی (اختیاری)", { exact: true })
        .fill("ثبت اولیه");
      await p
        .getByRole("button", { name: "فقط ذخیرهٔ نمره", exact: true })
        .click();
      await p
        .getByRole("status")
        .filter({ hasText: "ارزیابی ذخیره شد" })
        .waitFor();
      async function publish(reason: string) {
        await p.getByRole("button", { name: "بررسی نمره‌ها و کارنامه", exact: true }).click();
        await p.getByText("زمان انتشار و توضیح سابقه", { exact: true }).click();
        await p
          .getByLabel("توضیح صدور (اختیاری)", { exact: true })
          .fill(reason);
        await p
          .getByRole("checkbox", {
            name: "نمره‌ها را بررسی کردم و نمایش این کارنامه به دانش‌آموز را تأیید می‌کنم.",
          })
          .check();
        const wait = p.waitForResponse(
          (r) =>
            r.url().endsWith("/publish") && r.request().method() === "POST",
        );
        await p
          .getByRole("button", { name: "تأیید و صدور کارنامه", exact: true })
          .click();
        const response = await wait;
        assert.equal(response.status(), 200, await response.text());
        return response.json();
      }
      const first = await publish("انتشار اولیه");
      assert.equal(first.score100, 40);
      await p.getByRole("button", { name: "تصحیح پاسخ‌ها", exact: true }).click();
      await p.getByText("ارجاع سؤال به بازبین مستقل").click();
      await p
        .getByLabel("دلیل بازبینی", { exact: true })
        .fill("بازبینی مستقل مورد نیاز است");
      const waitRequest = p.waitForResponse((r) =>
        r.url().endsWith("/review/" + question.id),
      );
      await p
        .getByRole("button", { name: "ارسال به بازبین مستقل", exact: true })
        .click();
      const req = await waitRequest;
      assert.equal(req.status(), 200);
      // Check the committed round through the read API and the visible acknowledgement.
      const accepted = await (await p.request.get(markAPI)).json();
      const round = accepted.reviews.find(
        (r: { questionId: string }) => r.questionId === question.id,
      );
      assert.ok(round);
      await p
        .getByRole("status")
        .filter({ hasText: "درخواست بازبینی مستقل ثبت شد" })
        .waitFor();
      assert.equal(
        await p.getByRole("textbox", { name: /روش.*از/ }).isEnabled(),
        false,
      );
      const reviewAPI = `/api/centers/school/reviews/${round.id}`;
      const own = await (await p.request.get(reviewAPI)).json();
      assert.equal(own.canReview, false);
      const a = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      await login(a, reviewerA);
      await a.goto(`/workspace/school/reviewing/review/${round.id}`);
      const blind = await (await a.request.get(reviewAPI)).json();
      assert.equal(blind.primary, null);
      assert.equal(blind.secondary, null);
      assert.ok(!JSON.stringify(blind).includes(attempt.id));
      assert.equal(
        (await a.request.get(reviewAPI + "/images/" + imageID)).status(),
        200,
      );
      assert.equal(
        (await learner.request.get(reviewAPI + "/images/" + imageID)).status(),
        403,
      );
      await a.getByRole("textbox", { name: /روش — از/ }).fill("۰٫۶۰");
      await a
        .getByLabel("بازخورد قابل انتشار", { exact: true })
        .fill("ارزیابی مستقل دوم");
      await a
        .getByLabel("دلیل داخلی تصمیم (الزامی)", { exact: true })
        .fill("بررسی مستقل روش");
      let dropped = false;
      await a.route("**/reviews/" + round.id + "/assess", async (route) => {
        if (!dropped) {
          dropped = true;
          const r = await route.fetch();
          assert.equal(r.status(), 200);
          await route.abort("failed");
        } else await route.continue();
      });
      await a.getByRole("button", { name: "ثبت تصمیم", exact: true }).click();
      await a
        .getByRole("button", { name: "تلاش دوبارهٔ ثبت تصمیم", exact: true })
        .waitFor();
      assert.equal(
        await a.getByRole("textbox", { name: /روش — از/ }).inputValue(),
        "۰٫۶۰",
      );
      await a
        .getByRole("button", { name: "تلاش دوبارهٔ ثبت تصمیم", exact: true })
        .click();
      await a
        .getByText("بازبینی بی‌نام · در انتظار حل اختلاف", { exact: true })
        .waitFor();
      await a.unroute("**/reviews/" + round.id + "/assess");
      const b = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      await login(b, reviewerB);
      await b.goto(`/workspace/school/reviewing/review/${round.id}`);
      for (const width of [1440, 1024, 390]) {
        await b.setViewportSize({ width, height: 1000 });
        assert.ok(
          await b.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await b.screenshot({
          path: `${dir}/conflict-${width}.png`,
          fullPage: true,
        });
      }
      await b.getByRole("textbox", { name: /روش — از/ }).fill("۰٫۵۰");
      await b
        .getByLabel("بازخورد قابل انتشار", { exact: true })
        .fill("جمع‌بندی اختلاف");
      await b
        .getByLabel("دلیل داخلی تصمیم (الزامی)", { exact: true })
        .fill("حل اختلاف توسط نفر سوم");
      await b.getByRole("button", { name: "ثبت تصمیم", exact: true }).click();
      await b
        .getByText("بازبینی بی‌نام · اختلاف حل شد", { exact: true })
        .waitFor();
      let current = await (
        await learner.request.get(attemptAPI + "/result")
      ).json();
      assert.equal(current.report.score100, 40);
      await p.reload();
      const second = await publish("انتشار حل اختلاف");
      assert.equal(second.version, 2);
      assert.equal(second.score100, 50);
      await learner.goto(`/workspace/school/attempts/${attempt.id}/result`);
      await learner
        .getByText("کارنامهٔ نسخهٔ ۲", { exact: true })
        .waitFor();
      await learner.locator("summary").filter({hasText:"درخواست بررسی نمره"}).click();
      await learner
        .getByLabel("توضیح اعتراض (الزامی)", { exact: true })
        .fill("درخواست بررسی دوبارهٔ بارم روش");
      const waitAppeal = learner.waitForResponse(
        (r) => r.url().endsWith("/appeals") && r.request().method() === "POST",
      );
      await learner
        .getByRole("button", { name: "ثبت اعتراض", exact: true })
        .click();
      const ar = await waitAppeal;
      assert.equal(ar.status(), 200, await ar.text());
      const appeal = await ar.json();
      await learner
        .getByRole("status")
        .filter({ hasText: "اعتراض به نسخهٔ مشخص کارنامه ثبت شد" })
        .waitFor();
      await a.goto(`/workspace/school/reviewing/appeal/${appeal.id}`);
      await a
        .getByLabel("تصمیم اعتراض", { exact: true })
        .selectOption("revise");
      await a.getByRole("textbox", { name: /روش — از/ }).fill("۰٫۷۰");
      await a
        .getByLabel("بازخورد قابل انتشار", { exact: true })
        .fill("اصلاح پس از اعتراض");
      await a
        .getByLabel("پاسخ قابل مشاهده برای هنرجو (الزامی)", { exact: true })
        .fill(
          "اعتراض بررسی شد؛ ارزیابی اصلاح شده پس از انتشار کارنامه قابل مشاهده است.",
        );
      await a
        .getByLabel("دلیل داخلی تصمیم (الزامی)", { exact: true })
        .fill("PRIVATE INTERNAL REASON");
      for (const width of [1440, 1024, 390]) {
        await a.setViewportSize({ width, height: 1000 });
        assert.ok(
          await a.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await a.screenshot({
          path: `${dir}/appeal-${width}.png`,
          fullPage: true,
        });
      }
      await a.getByRole("button", { name: "ثبت تصمیم", exact: true }).click();
      await a
        .getByText("تصمیم ثبت‌شده: اصلاح ارزیابی", { exact: true })
        .waitFor();
      current = await (
        await learner.request.get(attemptAPI + "/result")
      ).json();
      assert.equal(current.report.score100, 50);
      assert.equal(current.appeals[0].state, "closed");
      assert.ok(!JSON.stringify(current).includes("PRIVATE"));
      await learner
        .getByRole("button", { name: "بازخوانی وضعیت اعتراض‌ها", exact: true })
        .click();
      await learner.getByText(/^پاسخ: اعتراض بررسی شد/).waitFor();
      await p.reload();
      const third = await publish("انتشار اصلاح اعتراض");
      assert.equal(third.version, 3);
      assert.equal(third.score100, 70);
      await learner.reload();
      await learner
        .getByText("کارنامهٔ نسخهٔ ۳", { exact: true })
        .waitFor();
      await learner.screenshot({
        path: dir + "/result-390.png",
        fullPage: true,
      });
      const historical = await (
        await learner.request.get(attemptAPI + "/result?version=1")
      ).json();
      assert.equal(historical.report.score100, 40);
      assert.deepEqual(errors, []);
      await fs.writeFile(
        dir + "/result.json",
        JSON.stringify(
          {
            exam: draft.id,
            sheet: sheetID,
            round: round.id,
            appeal: appeal.id,
            versions: [first.version, second.version, third.version],
            scores: [first.score100, second.score100, third.score100],
            errors,
          },
          null,
          2,
        ),
      );
    } catch (e) {
      console.error("review acceptance failure", e);
      for (const [i, page] of browser
        .contexts()
        .flatMap((c) => c.pages())
        .entries()) {
        await page
          .screenshot({
            path: dir + `/failure-${i}.png`,
            fullPage: true,
            timeout: 5000,
          })
          .catch(() => {});
        await fs.writeFile(
          dir + `/failure-${i}.txt`,
          await page
            .locator("body")
            .innerText({ timeout: 2000 })
            .catch(() => "unavailable"),
        );
      }
      throw e;
    } finally {
      await browser.close();
    }
  },
);
