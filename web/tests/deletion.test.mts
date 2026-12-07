import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

test(
  "حذف، وابستگی، انصراف، بازیابی و تعارض نسخه در دسکتاپ و موبایل",
  { timeout: 180000 },
  async () => {
    const baseURL = process.env.AREZO_TEST_WEB_URL;
    assert.ok(baseURL);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN,
    });
    try {
      const page = await browser.newPage({
          baseURL,
          viewport: { width: 1440, height: 1000 },
        }),
        suffix = randomUUID().slice(0, 8),
        title = "سال پذیرش حذف " + suffix,
        periodTitle = "دوره حذف " + suffix,
        api = "/api/centers/school",
        root = "/workspace/school";
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      const resourcesResponse = await page.request.get(api + "/deletions");
      assert.equal(resourcesResponse.status(), 200);
      const resources = await resourcesResponse.json();
      for (const resource of resources.resources) {
        for (const mode of ["live", "deleted"]) {
          const listing = await page.request.get(
            api +
              "/deletions?" +
              new URLSearchParams({ resource: resource.code, mode }),
          );
          assert.equal(
            listing.status(),
            200,
            resource.code + ": " + (await listing.text()),
          );
          const records = await listing.json();
          assert.ok(records.items.length <= 20);
        }
      }
      const created = await page.request.post(api + "/education/years", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          value: {
            id: "",
            title,
            startsOn: "2026-01-01",
            endsOn: "2026-12-31",
            unitMinutes: 60,
            active: true,
            revision: 0,
            periods: [
              {
                id: "",
                title: periodTitle,
                startsOn: "2026-01-01",
                endsOn: "2026-06-30",
              },
            ],
          },
        },
      });
      assert.equal(created.status(), 200, await created.text());
      const year = await created.json();
      await page.goto(root + "/education?q=" + encodeURIComponent(title));
      const card = page.locator("article").filter({ hasText: title });
      await card
        .getByRole("button", { name: "حذف", exact: true })
        .first()
        .click();
      let dialog = page.getByRole("dialog", { name: "حذف رکورد", exact: true });
      await dialog.getByText("حذف در وضعیت فعلی ممکن نیست").waitFor();
      assert.ok(
        await dialog
          .getByRole("button", { name: "حذف رکورد", exact: true })
          .isDisabled(),
      );
      assert.match(await dialog.innerText(), /وابسته/);
      await mkdir("/tmp/arezo-deletion", { recursive: true });
      await page.screenshot({
        path: "/tmp/arezo-deletion/blocked-desktop.png",
        fullPage: true,
      });
      await dialog.getByRole("button", { name: "انصراف", exact: true }).click();
      await card
        .getByRole("button", { name: "حذف", exact: true })
        .nth(1)
        .click();
      await dialog.getByText(periodTitle, { exact: true }).waitFor();
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      const live =
        root + "/deletions?resource=years&q=" + encodeURIComponent(title);
      await page.goto(live);
      await page
        .getByRole("row")
        .filter({ hasText: title })
        .getByRole("button", { name: "حذف", exact: true })
        .click();
      await dialog.getByRole("checkbox").waitFor();
      assert.ok(
        await dialog
          .getByRole("button", { name: "حذف رکورد", exact: true })
          .isDisabled(),
      );
      await dialog.getByRole("button", { name: "انصراف", exact: true }).click();
      let lookup = await page.request.get(
        api + "/education/years?id=" + year.id,
      );
      assert.equal((await lookup.json()).total, 1, "cancel changed data");
      await page
        .getByRole("row")
        .filter({ hasText: title })
        .getByRole("button", { name: "حذف", exact: true })
        .click();
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      await page.getByText("رکوردی پیدا نشد", { exact: true }).waitFor();
      lookup = await page.request.get(api + "/education/years?id=" + year.id);
      assert.equal((await lookup.json()).total, 0, "deleted year still listed");
      await page
        .getByRole("link", { name: "موارد حذف‌شده", exact: true })
        .click();
      const row = page.getByRole("row").filter({ hasText: title });
      await row.getByRole("button", { name: "بازیابی", exact: true }).waitFor();
      await page.screenshot({
        path: "/tmp/arezo-deletion/trash-desktop.png",
        fullPage: true,
      });
      await row.getByRole("button", { name: "بازیابی", exact: true }).click();
      dialog = page.getByRole("dialog", { name: "بازیابی رکورد", exact: true });
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "بازیابی رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      lookup = await page.request.get(api + "/education/years?id=" + year.id);
      const restored = (await lookup.json()).items[0];
      assert.equal(restored.active, false);
      assert.equal(restored.periods.length, 0);
      const gradeRes = await page.request.post(api + "/education/catalog", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          value: {
            id: "",
            kind: "grade",
            code: suffix,
            title: "پایه حذف " + suffix,
            active: true,
            revision: 0,
          },
        },
      });
      assert.equal(gradeRes.status(), 200, await gradeRes.text());
      const grade = await gradeRes.json();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(
        root +
          "/deletions?resource=catalog&q=" +
          encodeURIComponent(grade.title),
      );
      await page
        .getByRole("row")
        .filter({ hasText: grade.title })
        .getByRole("button", { name: "حذف", exact: true })
        .click();
      dialog = page.getByRole("dialog", { name: "حذف رکورد", exact: true });
      await dialog.getByRole("checkbox").waitFor();
      const bounds = await dialog.boundingBox();
      assert.ok(
        bounds &&
          bounds.x >= 0 &&
          bounds.width <= 390 &&
          bounds.y >= 0 &&
          bounds.height <= 844 &&
          bounds.y + bounds.height <= 844,
        "dialog exceeds viewport",
      );
      const horizontal = await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      );
      assert.equal(horizontal, false, "mobile horizontal overflow");
      await page.screenshot({
        path: "/tmp/arezo-deletion/confirm-mobile.png",
        fullPage: false,
      });
      const changed = await page.request.put(
        api + "/education/catalog/" + grade.id,
        {
          data: {
            requestId: randomUUID(),
            expectedRevision: grade.revision,
            value: { ...grade, title: grade.title + " اصلاح" },
          },
        },
      );
      assert.equal(changed.status(), 200, await changed.text());
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.getByRole("alert").waitFor();
      assert.match(await dialog.getByRole("alert").innerText(), /تغییر/);
      await dialog
        .getByRole("button", { name: "بررسی دوباره", exact: true })
        .click();
      await dialog.getByText(grade.title + " اصلاح", { exact: true }).waitFor();
      await dialog.getByRole("checkbox").check();
      await dialog
        .getByRole("button", { name: "حذف رکورد", exact: true })
        .click();
      await dialog.waitFor({ state: "hidden" });
      const student = await browser.newPage({
        baseURL,
        viewport: { width: 390, height: 844 },
      });
      await student.goto("/login/school");
      await student.getByLabel("شماره موبایل یا نام کاربری").fill("sara");
      await student
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await student.getByRole("button", { name: "ورود", exact: true }).click();
      await student.waitForURL("**/workspace/school");
      assert.equal(
        (await student.request.get(api + "/deletions")).status(),
        403,
      );
      assert.equal(
        await student.getByRole("button", { name: "حذف", exact: true }).count(),
        0,
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
