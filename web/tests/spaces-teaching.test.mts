import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { educationReferences, chooseCatalog } from "./fixtures/education.mts";

test(
  "فضا، تجهیزات، کلاس و ارائه با کنترل کمبود و بازخوانی",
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
        api = "/api/centers/school/education",
        root = "/workspace/school",
        refs = () => educationReferences(page.request);
      await page.goto("/login/school");
      await page.getByLabel("شماره موبایل یا نام کاربری").fill("manager");
      await page
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await page.getByRole("button", { name: "ورود", exact: true }).click();
      await page.waitForURL("**/workspace/school");
      const edu = await refs();
      async function post(path: string, value: unknown) {
        const r = await page.request.post(api + path, {
          data: { requestId: randomUUID(), expectedRevision: 0, value },
        });
        assert.equal(r.status(), 200, await r.text());
        return r.json();
      }
      const grade = await post("/catalog", {
        kind: "grade",
        code: suffix,
        title: "پایه پذیرش " + suffix,
        active: true,
        parentId: "",
      });
      const year = await post("/years", {
        title: "سال منابع " + suffix,
        startsOn: "2026-09-23",
        endsOn: "2027-06-22",
        unitMinutes: 60,
        active: true,
        periods: [
          {
            id: "",
            title: "نیم‌سال اول",
            startsOn: "2026-09-23",
            endsOn: "2027-01-20",
          },
        ],
      });
      const instructor = await page.request.put(api + "/instructors/roya", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          value: {
            yearId: year.id,
            dailyMinutes: 360,
            weeklyMinutes: 1080,
            courseIds: [edu.course.id],
            availability: [{ day: 0, start: 480, end: 840 }],
            exceptions: [],
          },
        },
      });
      assert.equal(instructor.status(), 200);
      const teacher = await instructor.json();
      await page
        .getByRole("link", { name: "فضا و تجهیزات", exact: true })
        .click();
      async function definition(tab: string, noun: string, title: string) {
        await page.goto(root + "/resources?tab=" + tab);
        await page
          .getByRole("button", { name: "+ تعریف " + noun, exact: true })
          .click();
        await page.getByLabel("نام " + noun, { exact: true }).fill(title);
        await page.getByLabel("کد " + noun, { exact: true }).fill(suffix);
        await page
          .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
          .click();
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        const r = await page.request.get(
          api +
            "/resource-definitions?kind=" +
            tab +
            "&q=" +
            encodeURIComponent(title),
        );
        assert.equal(r.status(), 200);
        const list = await r.json();
        return list.items[0];
      }
      const kind = await definition(
          "space-type",
          "نوع فضا",
          "کارگاه طراحی " + suffix,
        ),
        equipment = await definition("equipment", "تجهیز", "سه‌پایه " + suffix);
      await page.goto(root + "/resources");
      await page
        .getByRole("link", { name: "+ تعریف فضا", exact: true })
        .click();
      const roomTitle = "کارگاه پذیرش " + suffix + " مناسب";
      await page.getByLabel("نام فضا", { exact: true }).fill(roomTitle);
      await page.getByLabel("کد فضا", { exact: true }).fill(suffix);
      await chooseCatalog(page, "نوع فضا", kind.title);
      await page.getByLabel("ظرفیت فضا، نفر", { exact: true }).fill("۱۸");
      await page
        .getByLabel("محل قرارگیری", { exact: true })
        .fill("ساختمان هنر، طبقهٔ اول");
      await chooseCatalog(page, "افزودن تجهیز", equipment.title);
      await page
        .getByLabel("تعداد " + equipment.title, { exact: true })
        .fill("۱۸");
      await page.screenshot({
        path: "/tmp/arezo-space-form-1440.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "ذخیرهٔ فضا", exact: true })
        .click();
      await page.waitForURL(/\/resources\/[0-9a-f-]{36}$/);
      const roomID = new URL(page.url()).pathname.split("/").at(-1)!;
      const room = await (
        await page.request.get(api + "/spaces/" + roomID)
      ).json();
      assert.equal(room.capacity, 18);
      assert.equal(room.equipment[0].quantity, 18);
      const badRoom = await post("/spaces", {
        code: "small-" + suffix,
        title: "کارگاه پذیرش " + suffix + " کوچک",
        kindId: kind.id,
        capacity: 17,
        location: "",
        equipment: [{ id: equipment.id, title: "جعلی", quantity: 17 }],
        active: true,
      });
      await page.goto(root + "/teaching?year=" + year.id);
      await page
        .getByRole("button", { name: "+ تعریف کلاس", exact: true })
        .click();
      const classTitle = "دهم الف " + suffix;
      await page.getByLabel("نام کلاس", { exact: true }).fill(classTitle);
      await page.getByLabel("کد کلاس", { exact: true }).fill(suffix);
      await chooseCatalog(
        page,
        "رشتهٔ کلاس",
        (
          await (
            await page.request.get(
              api + "/catalog?kind=track&id=" + edu.course.trackId,
            )
          ).json()
        ).items[0].title,
      );
      await chooseCatalog(page, "پایهٔ کلاس", grade.title);
      await page.getByLabel("ظرفیت کلاس، نفر", { exact: true }).fill("۱۸");
      await page.screenshot({ path: "/tmp/arezo-class-dialog-1440.png" });
      await page
        .getByRole("button", { name: "ذخیرهٔ اطلاعات", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page
        .getByRole("link", { name: "ارائه‌های درس", exact: true })
        .click();
      await page
        .getByRole("link", { name: "+ تعریف ارائهٔ درس", exact: true })
        .click();
      const title = "ارائهٔ طراحی " + suffix;
      await page.getByLabel("عنوان ارائه", { exact: true }).fill(title);
      await chooseCatalog(page, "دورهٔ ارائه", "نیم‌سال اول");
      await chooseCatalog(page, "کلاس ارائه", classTitle);
      await chooseCatalog(page, "درس ارائه", edu.course.title);
      await chooseCatalog(page, "افزودن دبیر ارائه", teacher.name);
      await page.screenshot({
        path: "/tmp/arezo-offering-step1-1440.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: /ساعات و منابع موردنیاز/ })
        .click();
      await page.getByLabel("ساعات مصوب عملی", { exact: true }).fill("۱۲");
      await page.getByLabel(/طول‌های مجاز جلسه، دقیقه/).fill("۱۸۰");
      await chooseCatalog(page, "نوع فضای موردنیاز", kind.title);
      await chooseCatalog(page, "افزودن تجهیز موردنیاز", equipment.title);
      await page
        .getByLabel("تعداد " + equipment.title, { exact: true })
        .fill("۱۸");
      await page.screenshot({
        path: "/tmp/arezo-offering-step2-1440.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: /فضای پیشنهادی و بازبینی/ })
        .click();
      await page
        .getByLabel("جست‌وجوی فضای پیشنهادی", { exact: true })
        .fill("کارگاه پذیرش " + suffix);
      const bad = page
        .locator(".planning-space-options article")
        .filter({ hasText: badRoom.title });
      await bad.waitFor();
      assert.equal(
        await bad
          .getByRole("button", { name: "انتخاب این فضا", exact: true })
          .isDisabled(),
        true,
      );
      assert.ok((await bad.innerText()).includes("ظرفیت ناکافی"));
      assert.ok((await bad.innerText()).includes("کمبود"));
      const good = page
        .locator(".planning-space-options article")
        .filter({ hasText: roomTitle });
      await good
        .getByRole("button", { name: "انتخاب این فضا", exact: true })
        .click();
      await page.screenshot({
        path: "/tmp/arezo-offering-spaces-1440.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "ذخیرهٔ ارائهٔ درس", exact: true })
        .click();
      await page.waitForURL(/\/teaching\/[0-9a-f-]{36}$/);
      const offeringID = new URL(page.url()).pathname.split("/").at(-1)!;
      const saved = await (
        await page.request.get(api + "/offerings/" + offeringID)
      ).json();
      assert.equal(saved.practicalMinutes, 720);
      assert.equal(saved.instructors.length, 1);
      assert.equal(saved.spaceId, roomID);
      assert.equal(saved.blockers.length, 0);
      await page.reload();
      await page
        .getByRole("button", { name: /ساعات و منابع موردنیاز/ })
        .click();
      assert.equal(
        await page.getByLabel("ساعات مصوب عملی", { exact: true }).inputValue(),
        "12",
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: "/tmp/arezo-offering-step2-390.png",
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page
        .getByRole("button", { name: /فضای پیشنهادی و بازبینی/ })
        .click();
      await page
        .getByLabel("جست‌وجوی فضای پیشنهادی", { exact: true })
        .fill("کارگاه پذیرش " + suffix);
      await page
        .locator(".planning-space-options article")
        .filter({ hasText: roomTitle })
        .waitFor();
      await page.screenshot({
        path: "/tmp/arezo-offering-spaces-390.png",
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      const changed = await page.request.put(api + "/spaces/" + roomID, {
        data: {
          requestId: randomUUID(),
          expectedRevision: room.revision,
          value: {
            ...room,
            capacity: 17,
            equipment: [{ ...room.equipment[0], quantity: 17 }],
          },
        },
      });
      assert.equal(changed.status(), 200);
      await page
        .getByRole("button", { name: "بررسی دوباره", exact: true })
        .click();
      const refreshed = page
        .locator(".planning-space-options article")
        .filter({ hasText: roomTitle });
      await refreshed.getByText("دارای مانع", { exact: true }).waitFor();
      assert.equal(
        await refreshed
          .getByRole("button", { name: /انتخاب شده/ })
          .isDisabled(),
        true,
      );
      const drift = await (
        await page.request.get(api + "/offerings/" + offeringID)
      ).json();
      assert.equal(drift.blockers.length, 2);
      const blocked = await page.request.put(api + "/offerings/" + offeringID, {
        data: { requestId: randomUUID(), expectedRevision: 1, value: saved },
      });
      assert.equal(blocked.status(), 422);
      await page.goto(root + "/teaching?tab=offerings&year=" + year.id);
      await page
        .getByRole("cell", { name: "نیازمند بازبینی", exact: true })
        .waitFor();
      await page.screenshot({
        path: "/tmp/arezo-offering-list-390.png",
        fullPage: true,
      });
      const mobileLink = page.getByRole("link", {
        name: "مشاهدهٔ ارائه ←",
        exact: true,
      });
      const bounds = await mobileLink.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({
        path: "/tmp/arezo-offering-list-1440.png",
        fullPage: true,
      });
      const student = await browser.newPage({ baseURL });
      await student.goto("/login/school");
      await student.getByLabel("شماره موبایل یا نام کاربری").fill("sara");
      await student
        .getByLabel("رمز عبور", { exact: true })
        .fill("Arezo-demo-1405");
      await student.getByRole("button", { name: "ورود", exact: true }).click();
      await student.waitForURL("**/workspace/school");
      for (const path of [
        "/spaces",
        "/spaces/" + roomID,
        "/offerings/" + offeringID,
        "/classes?yearId=" + year.id,
      ])
        assert.equal((await student.request.get(api + path)).status(), 403);
    } finally {
      await browser.close();
    }
  },
);
