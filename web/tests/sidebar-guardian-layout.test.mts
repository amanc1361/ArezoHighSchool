import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
test(
  "رنگ و چیدمان سایدبار پس از ناوبری و فرم کامل ارتباط ولی",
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
        viewport: { width: 1834, height: 814 },
      });
      page.setDefaultTimeout(15000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      await mkdir("/tmp/arezo-layout-regression", { recursive: true });
      for (const suffix of [
        "",
        "/education",
        "/guardians",
        "/resources/new",
        "/teaching",
        "/calendar",
        "/exams/new",
        "",
      ]) {
        await page.goto("/workspace/school" + suffix);
        await page.locator(".workspace-sidebar").waitFor({ state: "visible" });
        const visual = await page
          .locator(".workspace-sidebar")
          .evaluate((element) => {
            const style = getComputedStyle(element),
              box = element.getBoundingClientRect(),
              nav = element.querySelector("nav")!.getBoundingClientRect(),
              footer = element
                .querySelector(".workspace-side-end")!
                .getBoundingClientRect();
            const expected = document.createElement("span");
            expected.style.background = "var(--navigation)";
            document.body.appendChild(expected);
            const token = getComputedStyle(expected).backgroundColor;
            expected.remove();
            return {
              background: style.backgroundColor,
              token,
              display: style.display,
              direction: style.flexDirection,
              height: box.height,
              view: innerHeight,
              navHeight: nav.height,
              footerBottom: footer.bottom,
              scrollWidth: element.scrollWidth,
              clientWidth: element.clientWidth,
            };
          });
        assert.equal(
          visual.background,
          visual.token,
          JSON.stringify({ suffix, ...visual }),
        );
        assert.notEqual(visual.background, "rgba(0, 0, 0, 0)");
        assert.equal(visual.display, "flex");
        assert.equal(visual.direction, "column");
        assert.ok(
          visual.navHeight > 100 && visual.footerBottom <= visual.view + 1,
          JSON.stringify({ suffix, ...visual }),
        );
        assert.equal(visual.scrollWidth, visual.clientWidth);
        const navScroll = await page
          .locator(".workspace-sidebar > nav")
          .evaluate((el) => {
            el.scrollTop = el.scrollHeight;
            return {
              bar: getComputedStyle(el).scrollbarWidth,
              overflow: el.scrollHeight > el.clientHeight,
              scrolled: el.scrollTop > 0,
            };
          });
        assert.equal(navScroll.bar, "none");
        assert.ok(!navScroll.overflow || navScroll.scrolled);
        const footerLinks = await page
          .locator(".workspace-sidebar .workspace-side-end > a")
          .evaluateAll((elements) =>
            elements.map((element) => element.getBoundingClientRect().top),
          );
        assert.ok(
          footerLinks[1] - footerLinks[0] >= 20,
          JSON.stringify(footerLinks),
        );
      }
      for (const suffix of ["/education", "/guardians", ""]) {
        const link = page.locator(
          '.workspace-sidebar a[href="/workspace/school' + suffix + '"]',
        );
        const group = link.locator("xpath=ancestor::details");
        if (
          (await group.count()) &&
          (await group.getAttribute("open")) === null
        )
          await group.locator("summary").click();
        await link.click();
        await page.waitForURL("**/workspace/school" + suffix);
        const background = await page
          .locator(".workspace-sidebar")
          .evaluate((element) => getComputedStyle(element).backgroundColor);
        assert.equal(background, "rgb(38, 26, 51)");
      }
      await page.screenshot({ path: "/tmp/arezo-layout-regression/home.png" });
      await page.goto("/workspace/school/guardians");
      await page
        .getByRole("button", { name: "+ ارتباط جدید", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "تعریف ارتباط ولی و هنرجو",
        exact: true,
      });
      await dialog.waitFor();
      const geometry = await dialog.evaluate((element) => {
        const r = element.getBoundingClientRect(),
          body = element.querySelector(".dialog-scroll")!,
          reason = element.querySelector("textarea")!.getBoundingClientRect(),
          footer = element.querySelector("footer")!.getBoundingClientRect();
        return {
          width: r.width,
          top: r.top,
          bottom: r.bottom,
          view: innerHeight,
          bodyOverflow: body.scrollHeight - body.clientHeight,
          reasonBottom: reason.bottom,
          footerTop: footer.top,
        };
      });
      assert.ok(geometry.width >= 850, JSON.stringify(geometry));
      assert.ok(
        geometry.reasonBottom <= geometry.footerTop + 1,
        JSON.stringify(geometry),
      );
      assert.ok(geometry.bodyOverflow <= 8, JSON.stringify(geometry));
      for (const name of [
        "ارتباط فعال باشد",
        "پروندهٔ تحصیلی",
        "کلاس‌ها",
        "درس‌ها",
        "گزارش حضور",
        "فعالیت‌ها و نتایج",
      ]) {
        assert.equal(await dialog.getByRole("checkbox", { name }).count(), 1, name);
      }
      await page.screenshot({
        path: "/tmp/arezo-layout-regression/guardian-desktop.png",
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => {
        const e = document.querySelector("dialog[open]")!;
        const r = e.getBoundingClientRect();
        return r.x >= 0 && r.right <= innerWidth + 1;
      });
      await dialog
        .getByLabel("دلیل ثبت یا تغییر ارتباط")
        .scrollIntoViewIfNeeded();
      const mobile = await dialog.evaluate((e) => {
        const r = e.getBoundingClientRect(),
          header = e.querySelector("header")!.getBoundingClientRect(),
          footer = e.querySelector("footer")!.getBoundingClientRect();
        return {
          x: r.x,
          right: r.right,
          view: innerWidth,
          header: header.top >= r.top,
          footer: footer.bottom <= r.bottom + 1,
          overflow: e.scrollWidth > e.clientWidth,
        };
      });
      assert.ok(
        mobile.header && mobile.footer && !mobile.overflow,
        JSON.stringify(mobile),
      );
      await page.screenshot({
        path: "/tmp/arezo-layout-regression/guardian-mobile.png",
      });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
