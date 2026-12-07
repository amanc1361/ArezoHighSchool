import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";

test(
  "گروه‌بندی منو و فرم‌های مشترک بدون ایجاد دادهٔ آزمایشی",
  { timeout: 90000 },
  async () => {
    assert.ok(process.env.AREZO_TEST_WEB_URL);
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN,
    });
    try {
      const page = await browser.newPage({
        baseURL: process.env.AREZO_TEST_WEB_URL,
        viewport: { width: 1440, height: 900 },
      });
      page.setDefaultTimeout(15000);
      page.on("dialog", (dialog) => dialog.accept());
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      const group = page
        .locator(".workspace-sidebar .workspace-nav-group")
        .filter({
          has: page.locator("summary", { hasText: "آموزش و برنامه‌ریزی" }),
        });
      await group.locator("summary").click();
      await group
        .getByRole("link", { name: "ساختار آموزشی", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "ساختار آموزشی", exact: true })
        .waitFor();
      assert.equal(
        await page
          .locator(".workspace-sidebar .workspace-link[aria-current=page]")
          .count(),
        1,
      );
      assert.equal(
        await page
          .locator(".workspace-sidebar .workspace-nav-group[open]")
          .count(),
        1,
      );
      await mkdir("/tmp/arezo-navigation-dialogs", { recursive: true });
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page
          .getByRole("button", { name: "+ تعریف سال تحصیلی", exact: true })
          .click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        const geometry = await dialog.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const body = element.querySelector(".dialog-scroll")!;
          const header = element
            .querySelector("header")!
            .getBoundingClientRect();
          const footer = element
            .querySelector("footer")!
            .getBoundingClientRect();
          const content = body.getBoundingClientRect();
          const originalHeader = header.top;
          body.scrollTop = body.scrollHeight;
          return {
            left: bounds.left,
            right: bounds.right,
            bottom: bounds.bottom,
            view: innerWidth,
            height: innerHeight,
            horizontalOverflow: element.scrollWidth > element.clientWidth,
            contentBottom: content.bottom,
            footerTop: footer.top,
            headerFixed:
              originalHeader ===
              element.querySelector("header")!.getBoundingClientRect().top,
            bodyOverflow: getComputedStyle(body).overflowY,
            pageLocked: getComputedStyle(document.body).overflow,
          };
        });
        assert.ok(
          geometry.left >= 0 &&
            geometry.right <= geometry.view &&
            geometry.bottom <= geometry.height,
          JSON.stringify(geometry),
        );
        assert.equal(geometry.horizontalOverflow, false);
        assert.equal(geometry.bodyOverflow, "auto");
        assert.equal(geometry.pageLocked, "hidden");
        assert.equal(geometry.headerFixed, true);
        assert.ok(geometry.contentBottom <= geometry.footerTop + 1);
        await page.screenshot({
          path: `/tmp/arezo-navigation-dialogs/modal-${width}.png`,
        });
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }
      await page.goto("/workspace/school/guardians");
      await page
        .getByRole("button", { name: "+ ارتباط جدید", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await dialog
        .getByRole("combobox", { name: "نسبت با هنرجو", exact: true })
        .selectOption("mother");
      const startsOn = await dialog
        .getByLabel("آغاز ارتباط و محدودهٔ سوابق", { exact: true })
        .inputValue();
      await dialog
        .getByLabel("پایان ارتباط و دسترسی", { exact: true })
        .fill(startsOn);
      await dialog
        .getByLabel("دلیل ثبت یا تغییر ارتباط")
        .fill("بررسی نمایش خطا بدون ذخیره");

      await dialog
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await dialog
        .getByRole("status")
        .filter({ hasText: "کامل کنید" })
        .waitFor();
      assert.equal(await dialog.getByRole("status").isVisible(), true);
      const chrome = await dialog.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const header = element.querySelector("header")!.getBoundingClientRect();
        const footer = element.querySelector("footer")!.getBoundingClientRect();
        const scroll = element.querySelector(".dialog-scroll")!;
        return {
          bottom: bounds.bottom,
          footerBottom: footer.bottom,
          headerVisible:
            header.top >= bounds.top && header.bottom <= bounds.bottom,
          footerVisible:
            footer.top >= bounds.top && footer.bottom <= bounds.bottom + 1,
          outerScroll: element.scrollTop,
          innerScroll: scroll.scrollTop,
          overflowingBody: scroll.scrollHeight > scroll.clientHeight,
        };
      });
      assert.equal(chrome.headerVisible, true, JSON.stringify(chrome));
      assert.equal(chrome.footerVisible, true, JSON.stringify(chrome));
      assert.equal(chrome.outerScroll, 0, JSON.stringify(chrome));
      assert.equal(chrome.overflowingBody, true);
      await page.screenshot({
        path: "/tmp/arezo-navigation-dialogs/mobile-validation.png",
      });
      await page.keyboard.press("Escape");
      await page.locator(".workspace-mobile-sections > summary").click();
      await page
        .locator(".workspace-mobile-sections .workspace-nav-group > summary")
        .filter({ hasText: "آموزش و برنامه‌ریزی" })
        .click();
      await page.screenshot({
        path: "/tmp/arezo-navigation-dialogs/mobile-menu.png",
      });
      await page
        .locator(".workspace-mobile-sections")
        .getByRole("link", { name: "ساختار آموزشی", exact: true })
        .click();
      await page.waitForURL("**/education");
      assert.equal(
        await page.locator(".workspace-mobile-sections").getAttribute("open"),
        null,
      );
      for (const [tab, title] of [
        ["track", "رشته"],
        ["course", "درس"],
        ["grade", "پایه"],
      ]) {
        await page.goto("/workspace/school/education?tab=" + tab);
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 900 });
          await page
            .getByRole("button", { name: "+ تعریف " + title, exact: true })
            .click();
          const form = page.getByRole("dialog");
          const bounds = await form.boundingBox();
          assert.ok(
            bounds && bounds.x >= 0 && bounds.x + bounds.width <= width,
          );
          assert.equal(
            await form.evaluate(
              (element) => element.scrollWidth > element.clientWidth,
            ),
            false,
          );
          await page.screenshot({
            path: `/tmp/arezo-navigation-dialogs/${tab}-${width}.png`,
          });
          await page.keyboard.press("Escape");
          await form.waitFor({ state: "hidden" });
        }
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
