import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
import { educationReferences } from "./fixtures/education.mts";
test(
  "blind rubric marking, failed acknowledgement, two graders and versioned candidate results",
  { timeout: 240000 },
  async () => {
    assert.equal(process.env.AREZO_MARKING_TEST_WRITES, "isolated");
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL && new URL(baseURL).port === "3101");
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN,
      }),
      dir = "/tmp/arezo-marking-acceptance";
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
      const staffContext = await browser.newContext({
        baseURL,
        viewport: { width: 1440, height: 1000 },
      });
      const p = await staffContext.newPage();
      await login(p, "manager");
      const refs = await educationReferences(p.request),
        fixtures = JSON.parse(
          await fs.readFile(
            new URL(
              "../../backend/internal/questions/testdata/formats.json",
              import.meta.url,
            ),
            "utf8",
          ),
        ),
        title = "پذیرش تصحیح " + randomUUID().slice(0, 8),
        questions: { id: string; version: number }[] = [];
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
      assert.equal(image.status(), 201, await image.text());
      const imageID = (await image.json()).id;
      for (const [i, f] of fixtures.entries()) {
        const r = await p.request.post("/api/centers/school/questions", {
          data: {
            requestId: randomUUID(),
            expectedVersion: 0,
            content: {
              kind: f.kind,
              formatVersion: 1,
              body: f.body,
              prompt: "صورت سؤال " + f.kind,
              choices: [],
              imageId: i === 6 ? imageID : "",
              alt: i === 6 ? "تصویر معیار" : "",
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
            instructions: "پذیرش تصحیح",
            opensLocal: local(new Date(Date.now() - 3600000)),
            closesLocal: local(new Date(Date.now() + 7200000)),
            minutes: 30,
            groups: [],
            users: ["sara"],
            questions,
            rules: {
              attempts: 1,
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
      const pub = await p.request.post(
        `/api/centers/school/exams/${draft.id}/publish`,
        { data: { revision: draft.revision } },
      );
      assert.equal(pub.status(), 200, await pub.text());
      const learner = await browser.newPage({
        baseURL,
        viewport: { width: 390, height: 1000 },
      });
      await login(learner, "sara");
      const start = await learner.request.post(
        `/api/centers/school/participation/${draft.id}/start`,
        { data: { requestId: randomUUID() } },
      );
      assert.equal(start.status(), 200, await start.text());
      let attempt = await start.json();
      const api = `/api/centers/school/attempts/${attempt.id}`;
      const answers = [
        { selected: ["b"] },
        { selected: ["a", "b"] },
        { values: { p: false } },
        { values: { a: true, b: false } },
        { values: { a: "PRIVATE ANSWER", b: "۱۲" } },
        { values: { p: "PRIVATE ANSWER" } },
        { text: "شرح روش ساخت", fileIds: [] as string[] },
        { text: "فایل", fileIds: [] as string[] },
        { text: "اثر", fileIds: [] as string[] },
        { pairs: { a: "y", b: "x" } },
      ];
      let uploaded = "";
      for (let i = 0; i < questions.length; i++) {
        if (i === 7) {
          const up = await learner.request.post(
            api + `/files/${questions[i].id}?requestId=${randomUUID()}`,
            {
              headers: { "X-Arezo-Request": "candidate" },
              multipart: {
                file: {
                  name: "سارا-پاسخ.png",
                  mimeType: "image/png",
                  buffer: await fs.readFile(
                    new URL("./fixtures/question.png", import.meta.url),
                  ),
                },
              },
            },
          );
          assert.equal(up.status(), 200, await up.text());
          uploaded = (await up.json()).id;
          answers[i].fileIds = [uploaded];
        }
        const save = await learner.request.put(api, {
          data: {
            requestId: randomUUID(),
            expectedRevision: attempt.revision,
            questionId: questions[i].id,
            answer: answers[i],
            ...(i < 9 ? { nextPosition: i + 1 } : {}),
          },
        });
        assert.equal(save.status(), 200, await save.text());
        attempt = await save.json();
      }
      const submitted = await learner.request.post(api + "/submit", {
        data: { revision: attempt.revision },
      });
      assert.equal(submitted.status(), 200, await submitted.text());
      await learner.goto(`/workspace/school/attempts/${attempt.id}/result`);
      await learner
        .getByText("کارنامه هنوز منتشر نشده است.", { exact: false })
        .waitFor();
      await p.goto(`/workspace/school/marking?exam=${draft.id}`);
      await p
        .getByRole("link", { name: /^بررسی پاسخ‌برگ / })
        .click();
      await p.waitForURL("**/marking/*");
      const sheetID = p.url().split("/").at(-1)!,
        markAPI = `/api/centers/school/marking/${sheetID}`;
      const detail = await (await p.request.get(markAPI)).json();
      assert.equal(detail.preview.pending, 3);
      assert.equal(detail.preview.score100, null);
      assert.ok(!JSON.stringify(detail).includes("سارا"));
      assert.ok(!JSON.stringify(detail).includes(attempt.id));
      assert.equal(detail.files[0].name, "پیوست 1");
      const file = await p.request.get(markAPI + "/files/" + uploaded);
      assert.equal(file.status(), 200);
      assert.ok(
        !String(file.headers()["content-disposition"]).includes("سارا"),
      );
      assert.equal(
        (await learner.request.get(markAPI + "/files/" + uploaded)).status(),
        403,
      );
      assert.equal(
        (await p.request.get(markAPI + "/images/" + imageID)).status(),
        200,
      );
      const criterion = p.getByRole("textbox", { name: /روش.*از/ });
      await criterion.fill("۰٫۵۰");
      await p.getByText("افزودن بازخورد برای هنرجو").click();
      await p
        .getByLabel("بازخورد در کارنامه", { exact: true })
        .fill("شرح روش نیاز به تکمیل دارد.");
      if (!await p.getByLabel("توضیح تکمیلی (اختیاری)").isVisible()) await p.getByText("دلیل ثبت در سابقه").click();
      await p
        .getByLabel("توضیح تکمیلی (اختیاری)", { exact: true })
        .fill("ارزیابی نخست");
      assert.equal(
        await p
          .getByRole("button", { name: "بررسی نمره‌ها و کارنامه", exact: true })
          .isEnabled(),
        false,
      );
      let dropped = false;
      await p.route("**/marking/" + sheetID + "/assess/*", async (route) => {
        if (!dropped) {
          dropped = true;
          const response = await route.fetch();
          assert.equal(response.status(), 200);
          await route.abort("failed");
        } else await route.continue();
      });
      await p
        .getByRole("button", { name: "فقط ذخیرهٔ نمره", exact: true })
        .click();
      await p
        .getByRole("button", { name: "پیگیری ثبت نمره", exact: true })
        .waitFor();
      assert.equal(await criterion.inputValue(), "۰٫۵۰");
      await p
        .getByRole("button", { name: "پیگیری ثبت نمره", exact: true })
        .click();
      await p
        .getByRole("status")
        .filter({ hasText: "ارزیابی ذخیره شد" })
        .waitFor();
      await p.unroute("**/marking/" + sheetID + "/assess/*");
      const tab = await p.context().newPage();
      await tab.goto(p.url());
      await tab.getByLabel("سؤال برای تصحیح").selectOption({index: 0});
      await tab.waitForFunction(
        () =>
          (document.getElementById("criterion-p") as HTMLInputElement)
            ?.value === "0.5",
      );
      const tasks = p.getByLabel("سؤال برای تصحیح");
      await tasks.selectOption({index: 1});
      await p.getByRole("textbox", { name: /روش.*از/ }).fill("۰");
      if (!await p.getByLabel("توضیح تکمیلی (اختیاری)").isVisible()) await p.getByText("دلیل ثبت در سابقه").click();
      await p
        .getByLabel("توضیح تکمیلی (اختیاری)", { exact: true })
        .fill("فایل فاقد شرح کافی است");
      await p
        .getByRole("button", { name: "فقط ذخیرهٔ نمره", exact: true })
        .click();
      await p
        .getByRole("status")
        .filter({ hasText: "ارزیابی ذخیره شد" })
        .waitFor();
      await tab.getByRole("textbox", { name: /روش.*از/ }).fill("۰٫۴۰");
      await tab
        .getByLabel("دلیل اصلاح نمره (الزامی)", { exact: true })
        .fill("ارزیابی هم‌زمان");
      const waitConflict = tab.waitForResponse(
        (r) => r.url().includes("/assess/") && r.request().method() === "POST",
      );
      await tab
        .getByRole("button", { name: "فقط ذخیرهٔ نمره", exact: true })
        .click();
      assert.equal((await waitConflict).status(), 409);
      assert.equal(
        await tab.getByRole("textbox", { name: /روش.*از/ }).inputValue(),
        "۰٫۴۰",
      );
      await tab
        .getByRole("checkbox", {
          name: "از تغییرات تأییدنشدهٔ این پنجره صرف‌نظر می‌کنم.",
        })
        .check();
      await tab
        .getByRole("button", { name: "دریافت وضعیت ذخیره‌شده", exact: true })
        .click();
      await tab
        .getByRole("status")
        .filter({ hasText: "وضعیت ثبت‌شده بازخوانی شد" })
        .waitFor();
      assert.equal(
        await tab.getByRole("textbox", { name: /روش.*از/ }).inputValue(),
        "0.5",
      );
      await tab.close();
      await tasks.selectOption({index: 2});
      await p.getByRole("textbox", { name: /خلاقیت.*از/ }).fill("۱");
      if (!await p.getByLabel("توضیح تکمیلی (اختیاری)").isVisible()) await p.getByText("دلیل ثبت در سابقه").click();
      await p
        .getByLabel("توضیح تکمیلی (اختیاری)", { exact: true })
        .fill("ارزیابی اثر");
      await p
        .getByRole("button", { name: "فقط ذخیرهٔ نمره", exact: true })
        .click();
      await p
        .getByRole("status")
        .filter({ hasText: "ارزیابی ذخیره شد" })
        .waitFor();
      for (const width of [1440, 1024, 390]) {
        await p.setViewportSize({ width, height: 1000 });
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        await p.screenshot({
          path: `${dir}/marking-${width}.png`,
          fullPage: true,
        });
      }
      async function release(reason: string) {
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
        const r = await wait;
        assert.equal(r.status(), 200, await r.text());
        return r.json();
      }
      const first = await release("انتشار نخست");
      assert.equal(first.score100, 850);
      await learner.reload();
      await learner
        .getByText("کارنامهٔ نسخهٔ ۱", { exact: true })
        .waitFor();
      let result = await (await learner.request.get(api + "/result")).json();
      assert.ok(!JSON.stringify(result).includes("PRIVATE"));
      assert.equal(result.report.score100, 850);
      await p.getByRole("button", { name: "تصحیح پاسخ‌ها", exact: true }).click();
      await tasks.selectOption({index: 0});
      await p.getByRole("textbox", { name: /روش.*از/ }).fill("۰٫۴۰");
      await p
        .getByLabel("دلیل اصلاح نمره (الزامی)", { exact: true })
        .fill("اصلاح مستند روش");
      await p
        .getByRole("button", { name: "فقط ذخیرهٔ نمره", exact: true })
        .click();
      await p
        .getByRole("status")
        .filter({ hasText: "ارزیابی ذخیره شد" })
        .waitFor();
      result = await (await learner.request.get(api + "/result")).json();
      assert.equal(result.report.score100, 850);
      const second = await release("انتشار اصلاح");
      assert.equal(second.version, 2);
      assert.equal(second.score100, 840);
      await learner.reload();
      await learner
        .getByText("کارنامهٔ نسخهٔ ۲", { exact: true })
        .waitFor();
      await learner.screenshot({
        path: dir + "/result-390.png",
        fullPage: true,
      });
      await learner.getByText("نسخه‌های کارنامه", {exact: true}).click();
      await learner.getByRole("link", { name: "نسخهٔ ۱", exact: true }).click();
      await learner
        .getByText("کارنامهٔ نسخهٔ ۱", { exact: true })
        .waitFor();
      const old = await (
        await learner.request.get(api + "/result?version=1")
      ).json();
      assert.equal(old.report.score100, 850);
      assert.deepEqual(errors, []);
      await fs.writeFile(
        dir + "/result.json",
        JSON.stringify(
          {
            exam: draft.id,
            sheet: sheetID,
            attempt: attempt.id,
            first: first.version,
            second: second.version,
            firstScore: first.score100,
            secondScore: second.score100,
            errors,
          },
          null,
          2,
        ),
      );
    } catch (e) {
      for (const [i, page] of browser
        .contexts()
        .flatMap((c) => c.pages())
        .entries()) {
        await page.screenshot({
          path: dir + `/failure-${i}.png`,
          fullPage: true,
        });
        await fs.writeFile(
          dir + `/failure-${i}.txt`,
          await page.locator("body").innerText(),
        );
        await fs.writeFile(
          dir + `/inputs-${i}.json`,
          JSON.stringify(
            await page
              .locator("input,textarea")
              .evaluateAll((nodes) =>
                nodes.map((n) => ({
                  html: n.outerHTML,
                  value: (n as HTMLInputElement).value,
                  valid: (n as HTMLInputElement).checkValidity(),
                })),
              ),
            null,
            2,
          ),
        );
      }
      throw e;
    } finally {
      await browser.close();
    }
  },
);
