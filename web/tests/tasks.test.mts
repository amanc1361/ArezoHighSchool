import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, type Page } from "playwright-core";

test(
  "task graph, personal access, shared views and notifications",
  { timeout: 150000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.equal(baseURL, "http://127.0.0.1:3127");
    assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
    assert.match(
      process.env.AREZO_TEST_DATABASE_URL || "",
      /@127\.0\.0\.1:15439\/arezo_phase6_notifications_/,
    );
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
      args: ["--no-sandbox"],
    });
    const errors: string[] = [];
    async function login(username: string) {
      const page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 950 },
      });
      page.on("pageerror", (e) => errors.push(e.message));
      assert.equal(
        (
          await page.request.post("/api/session", {
            data: { username, password: "Arezo-demo-1405", center: "school" },
          })
        ).status(),
        204,
      );
      return page;
    }
    async function capture(page: Page, name: string) {
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 950 });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => scrollTo(0, 0));
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          "overflow " + name + width,
        );
        await page.screenshot({
          path: "../.impeccable/review/tasks-" + name + "-" + width + ".png",
          fullPage: true,
        });
      }
      await page.setViewportSize({ width: 1440, height: 950 });
    }
    const root = "/api/centers/school/tasks",
      notify = "/api/centers/school/notifications",
      url = "/workspace/school/tasks";
    try {
      const admin = await login("manager"),
        teacher = await login("roya"),
        student = await login("sara");
      assert.equal((await student.request.get(root)).status(), 403);
      assert.equal(
        (await admin.request.get("/api/centers/academy/tasks")).status(),
        403,
      );
      const result = await admin.request.get(root);
      assert.equal(result.status(), 200, await result.text());
      const initial = await result.json();
      const teacherID = initial.people.find((p: any) =>
        p.name.includes("احمدی"),
      ).id;
      const managerID = initial.people.find((p: any) =>
        p.name.includes("مدیر"),
      ).id;
      const rules = await (await admin.request.get(notify + "/rules")).json();
      for (const kind of ["task.assigned", "task.overdue"]) {
        const rule = rules.find((r: any) => r.kind === kind);
        assert.deepEqual(rule.config.audiences, ["owner"]);
        const response = await admin.request.put(notify + "/rules/" + kind, {
          data: {
            requestId: randomUUID(),
            revision: 0,
            config: {
              ...rule.config,
              enabled: true,
              channels: ["inapp", "sms"],
            },
          },
        });
        assert.equal(response.status(), 200, await response.text());
      }
      await admin.goto(url);
      await admin.getByRole("button", { name: "افزودن کار" }).click();
      await admin
        .locator("input[name=title]")
        .fill("آماده‌سازی نمایشگاه پایان ترم");
      await admin.locator("select[name=owner]").selectOption(teacherID);
      await admin
        .locator("textarea[name=description]")
        .fill("آثار منتخب هر کلاس و فهرست تجهیزات را بررسی کنید.");
      await capture(admin, "form");
      await admin.getByRole("button", { name: "ذخیرهٔ کار" }).click();
      await admin
        .getByRole("heading", { name: "مشخصات کار" })
        .waitFor({ timeout: 8000 });
      const first = (await (await admin.request.get(root)).json()).items[0];
      async function change(data: any, status = 200, user = admin) {
        const response = await user.request.post(root, {
          data: { requestId: randomUUID(), ...data },
        });
        assert.equal(response.status(), status, await response.text());
        return response.json();
      }
      const definition = {
        action: "save",
        owner: managerID,
        due: initial.today,
      };
      const child = {
        ...definition,
        title: "انتخاب آثار هنرجویان",
        helper: teacherID,
        parent: first.id,
        requestId: randomUUID(),
      };
      const second = await change(child);
      assert.equal((await change(child)).id, second.id);
      await change({ ...child, title: "تغییر تکراری" }, 409);
      await change(
        {
          ...definition,
          id: second.id,
          revision: 1,
          parent: first.id,
          prerequisite: first.id,
          title: "چرخه",
        },
        422,
      );
      await change(
        { action: "move", id: first.id, revision: 1, status: "done" },
        422,
      );
      await change(
        { action: "move", id: second.id, revision: 1, status: "doing" },
        200,
        teacher,
      );
      await change(
        { action: "move", id: second.id, revision: 1, status: "done" },
        409,
      );
      const privateTask = await change({
        ...definition,
        title: "تنظیم صورت‌جلسهٔ مدیریت",
      });
      await change(
        { action: "note", id: privateTask.id, revision: 1, comment: "test" },
        403,
        teacher,
      );
      await change({
        ...definition,
        title: "هماهنگی بازدید خانواده‌ها",
        prerequisite: first.id,
      });
      await change({
        ...definition,
        title: "بازبینی تجهیزات کارگاه",
        owner: teacherID,
        due: "2020-05-01",
      });
      assert.equal(
        (await (await teacher.request.get(root)).json()).items.length,
        3,
      );
      await admin.goto(url);
      await admin
        .getByText("تنظیم صورت‌جلسهٔ مدیریت", { exact: true })
        .waitFor();
      await capture(admin, "list");
      await admin.getByRole("button", { name: "تابلو", exact: true }).click();
      await admin.setViewportSize({ width: 390, height: 900 });
      const start = admin.getByRole("button", {
        name: "شروع کار، تنظیم صورت‌جلسهٔ مدیریت",
      });
      await start.press("Enter");
      await admin
        .getByRole("button", { name: "اتمام کار، تنظیم صورت‌جلسهٔ مدیریت" })
        .waitFor();
      await capture(admin, "board");
      await admin.getByRole("button", { name: "تقویم", exact: true }).click();
      await admin.getByText("انتخاب آثار هنرجویان", { exact: true }).waitFor();
      await capture(admin, "calendar");
      await teacher.setViewportSize({ width: 390, height: 900 });
      await teacher.goto(url);
      await teacher.getByText(first.title, { exact: true }).click();
      await teacher
        .locator("textarea[name=comment]")
        .fill("فهرست آثار آماده شد.");
      await teacher.locator("input[type=file]").setInputFiles({
        name: "works.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("selected"),
      });
      await teacher
        .getByRole("button", { name: "ثبت یادداشت و پیوست" })
        .click();
      const file = teacher.getByRole("link", { name: "works.txt" });
      await file.waitFor({ timeout: 8000 });
      const path = (await file.getAttribute("href"))!;
      assert.equal(await (await admin.request.get(path)).text(), "selected");
      assert.equal((await student.request.get(path)).status(), 403);
      await capture(teacher, "detail");
      await teacher.locator("select[name=status]").selectOption("doing");
      await teacher.getByRole("button", { name: "ثبت وضعیت" }).press("Enter");
      await teacher.getByText("تغییرات ذخیره شد.", { exact: true }).waitFor();
      await change(
        { action: "move", id: second.id, revision: 2, status: "done" },
        200,
        teacher,
      );
      await teacher.reload();
      await teacher.locator("select[name=status]").selectOption("done");
      await teacher.getByRole("button", { name: "ثبت وضعیت" }).click();
      await teacher.getByText("تغییرات ذخیره شد.", { exact: true }).waitFor();
      for (let i = 0; i < 60; i++) {
        const inbox = await (
          await teacher.request.get(notify + "/inbox")
        ).json();
        if (inbox.items.some((x: any) => x.kind === "task.overdue")) break;
        await teacher.waitForTimeout(300);
      }
      const inbox = await (await teacher.request.get(notify + "/inbox")).json();
      assert.equal(
        inbox.items.filter((x: any) => x.kind === "task.overdue").length,
        1,
      );
      assert.ok(inbox.items.some((x: any) => x.kind === "task.assigned"));
      assert.ok(!inbox.items.some((x: any) => x.sourceUrl.endsWith(first.id)));
      await teacher.goto(
        inbox.items.find((x: any) => x.kind === "task.overdue").sourceUrl,
      );
      await teacher
        .getByRole("heading", { name: "بازبینی تجهیزات کارگاه" })
        .waitFor();
      const current = (await (await admin.request.get(root)).json()).items;
      const completed = current.find((item: any) => item.id === first.id);
      await change({
        ...definition,
        id: first.id,
        title: first.title,
        revision: completed.revision,
      });
      assert.equal((await teacher.request.get(path)).status(), 403);
      const overdue = current.find(
        (item: any) => item.title === "بازبینی تجهیزات کارگاه",
      );
      await change({
        ...definition,
        id: overdue.id,
        owner: teacherID,
        title: overdue.title,
        revision: overdue.revision,
      });
      const refreshed = await (
        await teacher.request.get(notify + "/inbox")
      ).json();
      assert.equal(
        refreshed.items.some((x: any) => x.kind === "task.overdue"),
        false,
      );
      const pair = await Promise.all(
        ["الف", "ب"].map((title) => change({ ...definition, title })),
      );
      const racing = await Promise.all(
        pair.map((task, index) =>
          admin.request.post(root, {
            data: {
              ...definition,
              title: "بررسی درخواست",
              requestId: randomUUID(),
              id: task.id,
              revision: 1,
              prerequisite: pair[1 - index].id,
            },
          }),
        ),
      );
      assert.deepEqual(
        racing.map((response) => response.status()).sort(),
        [200, 422],
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
