import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, type Page } from "playwright-core";

test("class register: 36 learners, real writes, lost receipt, grades, publication and mobile", { timeout: 240000 }, async () => {
  assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
  const baseURL = process.env.AREZO_TEST_WEB_URL;
  assert.equal(baseURL, "http://127.0.0.1:3139");
  const f = JSON.parse(await fs.readFile("/tmp/arezo-register-fixture.json", "utf8"));
  assert.match(f.center, /^workshop-[0-9a-f-]{36}$/);
  const dir = "/tmp/arezo-class-register";
  await fs.mkdir(dir, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || "/opt/google/chrome/chrome", headless: true, args: ["--no-sandbox"] });
  const errors: string[] = [];
  const path = `/workspace/${f.center}/classroom/${f.offeringId}`;
  const api = `/api/centers/${f.center}`;
  const attendance = api + "/attendance/" + f.sessionId;
  const batch = api + "/classroom/courses/" + f.offeringId + "/grades/batch";
  async function actor(user: string, width = 1366) {
    const p = await browser.newPage({ baseURL, viewport: { width, height: 900 } });
    p.setDefaultTimeout(25000);
    p.on("pageerror", (e) => errors.push(e.message));
    const login = await p.request.post("/api/session", { data: { username: user, password: "Arezo-demo-1405", center: f.center } });
    assert.equal(login.status(), 204, await login.text());
    return p;
  }
  async function ready(p: Page) {
    await p.getByRole("table").waitFor();
    await p.getByRole("combobox", { name: /منتخب/ }).waitFor({ state: "visible" });
    await p.waitForFunction(() => !document.querySelector('[aria-label="دریافت دفتر کلاس"]'));
  }
  async function capture(p: Page, name: string) {
    await p.evaluate(() => document.fonts.ready);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "document overflow: " + name);
    await p.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  }
  try {
    const p = await actor(f.teacher), concurrent = await actor(f.teacher), student = await actor(f.student, 390);
    await p.goto("/workspace/" + f.center + "/attendance/" + f.sessionId);
    const roster = p.getByRole("list", { name: "هنرجویان جلسه" });
    const first = roster.getByRole("listitem").first();
    await first.getByRole("button", { name: "غایب", exact: true }).click();
    await p.getByRole("button", { name: "ثبت‌نشده‌های همین صفحه به‌عنوان حاضر" }).click();
    assert.equal(await first.getByRole("combobox").inputValue(), "absent");
    assert.equal(await roster.getByRole("listitem").nth(1).getByRole("combobox").inputValue(), "present");
    await p.getByRole("button", { name: "بازگردانی", exact: true }).click();
    assert.equal(await first.getByRole("combobox").inputValue(), "unmarked");
    await p.goto(path); await ready(p);
    assert.equal(await p.locator("tbody tr").count(), 36, "audiences include the second page");
    await p.getByRole("combobox", { name: "جلسهٔ منتخب" }).selectOption(f.sessionId);
    await concurrent.goto(path); await ready(concurrent);
    await concurrent.getByRole("combobox", { name: "جلسهٔ منتخب" }).selectOption(f.sessionId);
    await capture(p, "attendance-desktop");

    const cell = p.locator("tbody tr").first().locator("td[data-selected]");
    await p.getByRole("button", { name: "ثبت‌نشده‌های فهرست فعلی: حاضر", exact: true }).click();
    await cell.getByRole("button", { name: "غایب", exact: true }).click();
    const second = p.locator("tbody tr").nth(1).locator("td[data-selected]");
    await second.getByRole("button", { name: "تأخیر", exact: true }).click();
    await second.getByRole("spinbutton").fill("7");
    const fillPresent = p.getByRole("button", { name: "ثبت‌نشده‌های فهرست فعلی: حاضر", exact: true });
    assert.equal(await fillPresent.isDisabled(), true);
    await p.getByText("ویرایش گروهی", { exact: true }).click();
    assert.equal(await p.locator("tbody tr").getByRole("checkbox").count(), 0);
    await p.getByText("ویرایش گروهی", { exact: true }).click();
    let acknowledged = false, requestID = "";
    await p.route("**" + attendance, async (route) => {
      if (route.request().method() !== "POST" || acknowledged) return route.continue();
      requestID = route.request().postDataJSON().requestId;
      assert.equal(route.request().postDataJSON().marks.length, 36);
      const response = await route.fetch();
      assert.equal(response.status(), 200, await response.text());
      acknowledged = true; await route.abort("failed");
    });
    await p.getByRole("button", { name: "ذخیرهٔ حضور و غیاب", exact: true }).click();
    await p.getByRole("button", { name: "پیگیری نتیجهٔ ثبت", exact: true }).waitFor();
    assert.equal(acknowledged, true);
    let data = await (await p.request.get(attendance)).json();
    assert.equal(data.session.revision, 1); assert.equal(data.session.marked, 36);
    const replay = p.waitForRequest((r) => r.method() === "POST" && r.url().endsWith(attendance));
    await p.getByRole("button", { name: "پیگیری نتیجهٔ ثبت", exact: true }).click();
    assert.equal((await replay).postDataJSON().requestId, requestID);
    await ready(p); await p.unroute("**" + attendance);
    data = await (await p.request.get(attendance)).json();
    assert.equal(data.session.revision, 1, "lost response retry is idempotent");

    await concurrent.locator("tbody tr").first().locator("td[data-selected]").getByRole("button", { name: "غایب", exact: true }).click();
    const conflict = concurrent.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(attendance));
    await concurrent.getByRole("button", { name: "ذخیرهٔ حضور و غیاب", exact: true }).click();
    assert.equal((await conflict).status(), 409);
    await concurrent.getByRole("button", { name: "صرف‌نظر از تغییرات باقی‌مانده و دریافت نسخهٔ تازه", exact: true }).waitFor();
    assert.equal(await concurrent.getByRole("button", { name: "ذخیرهٔ حضور و غیاب", exact: true }).isDisabled(), true);

    for (const width of [360, 390, 430]) {
      await p.setViewportSize({ width, height: 844 });
      await capture(p, "attendance-" + width);
      assert.equal(await p.locator("tbody tr").first().locator("td:visible").count(), 1);
    }
    await p.getByText("نمایش دفتر", {exact: true}).click();
    await p.getByRole("button", { name: "نمای دفتر", exact: true }).click();
    const scroll = p.getByRole("region", { name: /دفتر قابل پیمایش/ });
    const anchored = await scroll.evaluate((el) => {
      const name = el.querySelector("tbody th")!;
      const before = name.getBoundingClientRect().right;
      el.scrollLeft = -400;
      return { fixed: Math.abs(name.getBoundingClientRect().right - before) < 2, scrollable: el.scrollWidth > el.clientWidth };
    });
    assert.ok(anchored.fixed && anchored.scrollable);
    await capture(p, "attendance-mobile-ledger");
    await p.getByRole("button", { name: "ثبت سریع", exact: true }).click();

    await p.getByRole("button", { name: "نمره‌ها", exact: true }).click(); await ready(p);
    await p.getByRole("combobox", { name: "ارزیابی منتخب" }).selectOption(f.activityIds[0]);
    assert.equal(await p.locator("tbody tr").count(), 36);
    const inputs = p.locator('input[data-grade="true"]:visible');
    const paste = (text: string) => inputs.first().evaluate((field, value) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", value);
      field.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
    }, text);
    await paste("۱۳\n۲۱");
    assert.equal(await inputs.first().inputValue(), "");
    await paste("۰\r\n۱۸٫۵\r\n");
    assert.equal(await inputs.first().inputValue(), "۰");
    assert.equal(await inputs.nth(1).inputValue(), "۱۸٫۵");
    assert.equal(await inputs.nth(2).inputValue(), "");
    await p.getByRole("button", { name: "بازگرداندن تغییرات", exact: true }).click();
    await p.getByText("ویرایش گروهی", { exact: true }).click();
    await p.locator("tbody tr").nth(0).getByRole("checkbox").check();
    await p.locator("tbody tr").nth(1).getByRole("checkbox").check();
    await p.getByRole("textbox", { name: "نمرهٔ مشترک" }).fill("۱۲");
    await p.getByRole("button", { name: "اعمال نمره برای ۲ نفر", exact: true }).click();
    assert.equal(await inputs.nth(0).inputValue(), "۱۲");
    assert.equal(await inputs.nth(1).inputValue(), "۱۲");
    assert.equal(await inputs.nth(2).inputValue(), "");
    await p.getByRole("button", { name: "بازگرداندن تغییرات", exact: true }).click();
    await inputs.nth(0).fill("۰"); await inputs.nth(0).press("Enter");
    assert.equal(await inputs.nth(1).evaluate((el) => document.activeElement === el), true);
    await inputs.nth(1).fill("۱۸٫۵");
    await p.locator("tbody tr").nth(0).getByRole("checkbox").check();
    await p.locator("tbody tr").nth(1).getByRole("checkbox").check();
    await p.getByLabel("بازخورد مشترک", { exact: true }).fill("بازخورد گروهی");
    await p.getByRole("button", { name: "اعمال تغییرات برای ۲ نفر", exact: true }).click();
    await inputs.nth(2).fill("۲۱");
    assert.equal(await inputs.nth(2).getAttribute("aria-invalid"), "true");
    assert.equal(await p.getByRole("button", { name: "ذخیرهٔ نمره‌ها", exact: true }).isDisabled(), true);
    await inputs.nth(2).press("Escape");
    assert.equal(await inputs.nth(2).inputValue(), "");
    await p.locator("tbody tr").nth(2).locator("td[data-selected] summary").click();
    await p.getByRole("combobox", { name: /نوع نمرهٔ/ }).filter({ visible: true }).selectOption("exempt");
    await p.getByRole("searchbox", { name: "پیدا کردن هنرجو" }).fill("نام ناموجود");
    assert.equal(await p.locator("tbody tr").count(), 0);
    const save = p.waitForResponse((r) => r.url().endsWith(batch) && r.request().method() === "POST");
    await p.getByRole("button", { name: "ذخیرهٔ نمره‌ها", exact: true }).click();
    assert.equal((await save).status(), 200);
    await p.getByRole("searchbox", { name: "پیدا کردن هنرجو" }).fill("");
    await ready(p);
    const detailURL = api + "/classroom/activities/" + f.activityIds[0];
    data = await (await p.request.get(detailURL)).json();
    const reviews = data.learners.items.filter((s: any) => s.review);
    assert.equal(reviews.length, 3);
    assert.equal(reviews.filter((s: any) => s.review.feedback === "بازخورد گروهی").length, 2);
    assert.equal(reviews.some((s: any) => s.review.status === "scored" && s.review.score === 0), true);
    assert.equal(reviews.some((s: any) => s.review.score === 1850), true);
    assert.equal(reviews.some((s: any) => s.review.status === "exempt"), true);
    assert.equal(reviews.every((s: any) => !s.publishedReview), true);
    assert.equal((await student.request.post(batch, { data: { requestId: crypto.randomUUID(), action: "grade", reason: "", marks: [{ activityId: f.activityIds[0], accountId: reviews[0].accountId, expectedRevision: 1, submissionVersion: 0, status: "scored", score: 100, feedback: "" }] } })).status(), 403);
    await capture(p, "grades-mobile");
    await p.setViewportSize({ width: 1366, height: 900 }); await p.getByRole("button", { name: "نمای دفتر", exact: true }).click();
    await capture(p, "grades-desktop");
    await p.getByRole("button", { name: "نمایش ۳ نمره به هنرجویان", exact: true }).click();
    await p.getByRole("textbox", { name: "دلیل انتشار", exact: true }).fill("انتشار نتایج آزمون دفتر");
    await p.getByRole("checkbox", { name: "انتشار این نتایج را تأیید می‌کنم.", exact: true }).check();
    const publish = p.waitForResponse((r) => r.url().endsWith(batch) && r.request().method() === "POST");
    await p.getByRole("button", { name: "تأیید انتشار نتایج", exact: true }).click();
    assert.equal((await publish).status(), 200); await ready(p);
    data = await (await p.request.get(detailURL)).json();
    assert.equal(data.learners.items.filter((s: any) => s.publishedReview).length, 3);
    assert.deepEqual(errors, []);
    await fs.writeFile(dir + "/result.json", JSON.stringify({ learners: 36, attendancePersisted: true, lostAcknowledgement: true, idempotentRetry: true, conflictBlocked: true, mobileWidths: [360, 390, 430], stickyNames: true, keyboardEntry: true, persianNumbers: true, zeroAndExempt: true, hiddenEditsSaved: true, draftsPrivate: true, publication: true, studentDenied: true, errors }, null, 2));
  } finally { await browser.close(); }
});
