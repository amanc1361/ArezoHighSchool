import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

test(
  "مودال‌های آموزش مستقل از چیدمان صفحه، در ایجاد و ویرایش و موبایل",
  { timeout: 120000 },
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
      });
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      for (const [resource, value] of [
        [
          "years",
          {
            id: "",
            title: "سال بررسی مودال " + randomUUID(),
            startsOn: "2026-09-23",
            endsOn: "2027-06-22",
            unitMinutes: 60,
            active: true,
            revision: 0,
            periods: [],
          },
        ],
        [
          "catalog",
          {
            id: "",
            kind: "grade",
            code: randomUUID(),
            title: "پایهٔ بررسی مودال",
            parentId: "",
            active: true,
            revision: 0,
          },
        ],
      ] as const) {
        const response = await page.request.post(
          "/api/centers/school/education/" + resource,
          { data: { requestId: randomUUID(), expectedRevision: 0, value } },
        );
        assert.equal(response.status(), 200);
      }
      for (const width of [1440, 390]) {
        await page.setViewportSize({
          width,
          height: width === 390 ? 844 : 1000,
        });
        for (const [tab, label] of [
          ["years", "سال تحصیلی"],
          ["track", "رشته"],
          ["course", "درس"],
          ["grade", "پایه"],
        ]) {
          await page.goto("/workspace/school/education?tab=" + tab);
          // Exercise a second route transition to catch CSS that remains loaded after navigation.
          await page
            .getByRole("link", {
              name: tab === "track" ? "درس‌ها" : "رشته‌های تحصیلی",
              exact: true,
            })
            .click();
          await page
            .getByRole("link", {
              name: {
                years: "سال و دوره",
                track: "رشته‌های تحصیلی",
                course: "درس‌ها",
                grade: "پایه‌ها",
              }[tab]!,
              exact: true,
            })
            .click();
          for (const mode of ["create", "edit"]) {
            const trigger =
              mode === "create"
                ? page.getByRole("button", {
                    name: "+ تعریف " + label,
                    exact: true,
                  })
                : page
                    .getByRole("button", { name: "ویرایش", exact: true })
                    .first();
            if (mode === "edit" && (await trigger.count()) === 0) continue;
            await trigger.click();
            const modal = page.getByRole("dialog");
            await modal.waitFor();
            const result = await modal.evaluate((d) => {
              const f = d.querySelector("form")!,
                field = d.querySelector(".dialog-scroll")!,
                header = d.querySelector("header")!,
                footer = d.querySelector("footer")!,
                box = d.getBoundingClientRect();
              return {
                bodyLevel: d.parentElement === document.body,
                width: box.width,
                x: box.x,
                right: box.right,
                view: innerWidth,
                overflow: d.scrollWidth > d.clientWidth,
                form: f.getBoundingClientRect().width,
                field: field.getBoundingClientRect().width,
                header: header.getBoundingClientRect().width,
                footer: footer.getBoundingClientRect().width,
                client: d.clientWidth,
              };
            });
            assert.equal(result.bodyLevel, true, JSON.stringify(result));
            assert.equal(result.overflow, false, JSON.stringify(result));
            assert.ok(
              result.x >= 0 && result.right <= result.view,
              JSON.stringify(result),
            );
            for (const key of ["form", "field", "header", "footer"] as const)
              assert.ok(
                Math.abs(result[key] - result.client) <= 2,
                JSON.stringify(result),
              );
            await page.screenshot({
              path: `/tmp/arezo-modal-${tab}-${mode}-${width}.png`,
            });
            await page
              .getByRole("button", { name: "بستن فرم", exact: true })
              .click();
            await modal.waitFor({ state: "hidden" });
            assert.equal(
              await page
                .getByRole("button", {
                  name: mode === "create" ? "+ تعریف " + label : "ویرایش",
                  exact: true,
                })
                .first()
                .evaluate((el) => el === document.activeElement),
              true,
            );
          }
        }
      }
    } finally {
      await browser.close();
    }
  },
);
