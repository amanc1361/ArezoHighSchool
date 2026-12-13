import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { chromium, type Page } from "playwright-core";
import type { components } from "../features/identity/schema.ts";
type Account = components["schemas"]["TuitionAccount"];
test(
  "tuition allocation, receipt, privacy, replay and reversal",
  { timeout: 140000 },
  async () => {
    assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
    assert.equal(process.env.AREZO_TUITION_ACCEPTANCE, "true");
    assert.equal(process.env.AREZO_TEST_WEB_URL, "http://127.0.0.1:3127");
    const file = process.env.AREZO_WORKSHOP_BROWSER_FIXTURE_FILE || "";
    assert.match(
      file,
      /^\/tmp\/arezo-notification-fixture-[A-Za-z0-9]+\.json$/,
    );
    const f = JSON.parse(await fs.readFile(file, "utf8"));
    assert.match(f.center, /^workshop-[0-9a-f-]{36}$/);
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN,
        headless: true,
        args: ["--no-sandbox"],
      }),
      errors: string[] = [],
      root = "/api/centers/" + f.center + "/tuition",
      route = "/workspace/" + f.center + "/tuition",
      notifications = "/api/centers/" + f.center + "/notifications";
    async function actor(user: string) {
      const p = await browser.newPage({
        baseURL: process.env.AREZO_TEST_WEB_URL,
        viewport: { width: 1440, height: 1000 },
      });
      p.setDefaultTimeout(9000);
      p.on("pageerror", (e) => errors.push(e.message));
      assert.equal(
        (
          await p.request.post("/api/session", {
            data: {
              username: user,
              password: "Arezo-demo-1405",
              center: f.center,
            },
          })
        ).status(),
        204,
      );
      return p;
    }
    try {
      const admin = await actor(f.user),
        student = await actor(f.student),
        parent = await actor(f.parent),
        reader = await actor(f.teacher);
      async function capture(p: Page, state: string) {
        for (const width of [320, 390, 768, 1024, 1440]) {
          await p.setViewportSize({ width, height: 960 });
          await p.evaluate(() => document.fonts.ready);
          await p.evaluate(
            () =>
              new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              ),
          );
          await p.evaluate(() => scrollTo(0, 0));
          await p.screenshot({
            path:
              "../.impeccable/review/tuition-" + state + "-" + width + ".png",
          });
          assert.ok(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "overflow " + state + width,
          );
        }
      }
      async function read(p: Page, id = ""): Promise<Account[]> {
        const r = await p.request.get(root + (id ? "?enrollment=" + id : ""));
        assert.equal(r.status(), 200, await r.text());
        return (await r.json()).items;
      }
      const items = await read(admin),
        a = items.find((a) => a.student === "هنرجوی آزمایشی 1")!;
      assert.ok(a);
      assert.deepEqual(await read(student), []);
      assert.equal((await parent.request.get(root)).status(), 403);
      const rules = await (
        await admin.request.get(notifications + "/rules")
      ).json();
      const rule = rules.find(
        (r: { kind: string }) => r.kind === "tuition.paid",
      );
      const saved = await admin.request.put(
        notifications + "/rules/tuition.paid",
        {
          data: {
            requestId: randomUUID(),
            revision: rule.revision,
            config: {
              ...rule.config,
              enabled: true,
              channels: ["inapp", "sms"],
            },
          },
        },
      );
      assert.ok(saved.ok(), await saved.text());
      const button = (name: string) =>
        admin.getByRole("button", { name, exact: true });
      const submit = async (name: string) => {
        const response = admin.waitForResponse(
          (r) =>
            r.request().method() === "POST" && r.url().endsWith("/tuition"),
        );
        await button(name).click();
        const r = await response;
        assert.equal(r.status(), 200, await r.text());
        await button("چاپ سند").waitFor();
        return {
          number: (await r.json()).number,
          data: r.request().postDataJSON(),
        };
      };
      await admin.goto(route);
      await admin.getByLabel("جست‌وجوی هنرجو").waitFor();
      await capture(admin, "list");
      await admin
        .getByRole("button")
        .filter({ hasText: /هنرجوی آزمایشی 1[^0-9]/ })
        .first()
        .click();
      await button("تعیین شهریه").click();
      await admin.getByLabel("شهریه (تومان)", { exact: true }).fill("۱۲۰۰۰۰۰");
      await admin.getByLabel("تخفیف (تومان)").fill("200000");
      await admin.getByLabel("تعداد اقساط").selectOption("2");
      const yesterday = new Date(Date.now() - 86400000 * 2);
      await admin.getByLabel("سررسید قسط ۱", { exact: true }).fill(
        new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          timeZone: "Asia/Tehran",
        }).format(yesterday),
      );
      await capture(admin, "issue");
      const issue = await submit("صدور صورتحساب");
      assert.equal(issue.data.enrollment, a.id);
      const [first] = await read(admin, a.id);
      assert.equal(first.overdue, 5000000);
      assert.equal(first.remaining, 10000000);
      assert.equal(first.nextDue, first.installments[1].due);
      await button("بازگشت به صورتحساب").click();
      await button("ثبت دریافت").click();
      await admin.getByLabel("مبلغ دریافتی (تومان)").fill("۶۵۰۰۰۰");
      await admin.getByLabel("کد پیگیری (اختیاری)").fill("PRIVATE_REF");
      await capture(admin, "pay");
      const pay = await submit("ثبت و نمایش رسید");
      await capture(admin, "receipt");
      await admin.emulateMedia({ media: "print" });
      assert.equal(
        await admin.locator(".workspace-sidebar").isVisible(),
        false,
      );
      assert.equal(await admin.getByRole("article").isVisible(), true);
      await admin.screenshot({
        path: "../.impeccable/review/tuition-print.png",
      });
      assert.equal(await admin.getByText(/PRIVATE_REF/).isVisible(), false);
      const paper = await admin.getByRole("article").boundingBox();
      assert.ok(
        paper &&
          paper.width >= 600 &&
          Math.abs(paper.x + paper.width / 2 - 720) < 5,
        "receipt centered in print layout",
      );
      await admin.pdf({
        format: "A4",
        path: "../.impeccable/review/tuition-print.pdf",
      });
      await admin.emulateMedia({ media: "screen" });
      const post = async (p: Page, data: object, status: number) => {
        const r = await p.request.post(root, { data });
        assert.equal(r.status(), status, await r.text());
        return r.json();
      };
      assert.equal((await post(admin, pay.data, 200)).number, pay.number);
      await post(admin, { ...pay.data, amount: 10 }, 409);
      await post(reader, pay.data, 403);
      await post(student, pay.data, 403);
      const [second] = await read(admin, a.id);
      assert.deepEqual(
        second.installments.map((p) => p.paid),
        [5000000, 1500000],
      );
      assert.deepEqual(
        [second.remaining, second.overdue, second.nextDue],
        [3500000, 0, first.nextDue],
      );
      await post(
        admin,
        { ...pay.data, revision: 2, requestId: randomUUID() },
        422,
      );
      assert.deepEqual(
        await read(student, items.find((i) => i.id !== a.id)!.id),
        [],
      );
      await student.goto(route + "?enrollment=" + a.id);
      await student.getByText("سوابق و رسیدها").waitFor();
      await capture(student, "student");
      await button("برگشت پرداخت").click();
      await admin.getByLabel("دلیل برگشت (داخلی)").fill("PRIVATE_REASON");
      const reversal = await submit("تأیید برگشت");
      await post(
        admin,
        { ...reversal.data, revision: 3, requestId: randomUUID() },
        409,
      );
      const [third] = await read(student, a.id);
      assert.equal(third.remaining, 10000000);
      assert.equal(third.overdue, 5000000);
      assert.equal(third.documents[0].original, pay.number);
      assert.ok(
        third.documents.every((d) => !d.reference && !d.reason && !d.actor),
      );
      const concurrent = await Promise.all(
        [1, 2].map(() =>
          admin.request.post(root, {
            data: { ...pay.data, requestId: randomUUID(), revision: 3 },
          }),
        ),
      );
      assert.deepEqual(concurrent.map((r) => r.status()).sort(), [200, 409]);
      for (let i = 0; i < 60; i++) {
        const inbox = await (
          await student.request.get(notifications + "/inbox?kind=tuition.paid")
        ).json();
        const sms = await (
          await admin.request.get(
            notifications + "/deliveries?kind=tuition.paid&channel=sms",
          )
        ).json();
        if (
          inbox.total === 2 &&
          sms.total === 2 &&
          sms.items.every(
            (item: { state: string }) => item.state === "simulated",
          )
        ) {
          assert.doesNotMatch(
            JSON.stringify([sms, inbox]),
            /PRIVATE_REF|PRIVATE_REASON/,
          );
          assert.ok(
            JSON.stringify(inbox).includes("/tuition?enrollment=" + a.id),
          );
          break;
        }
        await admin.waitForTimeout(300);
        assert.ok(i < 59, "missing tuition notification");
      }
      const [last] = await read(admin, a.id);
      assert.equal(last.documents.length, 4);
      assert.equal(last.remaining, 3500000);
      await admin.goto(route);
      await admin.getByLabel("وضعیت شهریه").selectOption("در جریان");
      await admin.getByLabel("جست‌وجوی هنرجو").fill("آزمایشی ۱");
      const result = admin
        .getByRole("button")
        .filter({ hasText: "هنرجوی آزمایشی" });
      assert.equal(await result.count(), 1);
      await capture(admin, "filtered");
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
