import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { chromium, type Page } from "playwright-core";
async function login(page: Page, user: string) {
  await page.goto("/login/school");
  await page.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await page.waitForURL("**/workspace/school");
}
function verifyPDF(path: string, landscape: boolean) {
  const metadata = execFileSync("pdfinfo", [path], { encoding: "utf8" });
  const size = metadata.match(/Page size:\s+([\d.]+) x ([\d.]+)/);
  assert.ok(size, "PDF page dimensions missing");
  const [width, height] = size.slice(1).map(Number);
  assert.ok(Math.abs(width - (landscape ? 842 : 595)) < 2);
  assert.ok(Math.abs(height - (landscape ? 595 : 842)) < 2);
}
// All educational data stays read-only. Only authentication may write.
test("پذیرش گزارش و چاپ بدون تغییر دادهٔ آموزشی", { timeout: 300000 }, async () => {
  assert.ok(process.env.AREZO_TEST_WEB_URL);
  const dir = process.env.AREZO_REPORT_ARTIFACTS || "/tmp/arezo-report-acceptance";
  await fs.mkdir(dir, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const errors: string[] = [];
  let blockedWrites = 0;
  try {
    for (const user of ["manager", "roya", "sara", "demo.parent01"]) {
      const page = await browser.newPage({ baseURL: process.env.AREZO_TEST_WEB_URL, viewport: { width: 1440, height: 1000 } });
      page.on("pageerror", e => errors.push(e.message));
      await page.route("**/api/**", async route => {
        if (!["GET", "HEAD"].includes(route.request().method()) && !new URL(route.request().url()).pathname.endsWith("/session")) { blockedWrites++; await route.abort(); }
        else await route.continue();
      });
      await login(page, user);
      if (["manager", "roya"].includes(user)) {
        for (const [kind, label] of [["overview", "حضور"], ["learning-overview", "فعالیت‌ها و نتایج"]]) {
          await page.goto(`/workspace/school/reports/${kind}`);
          const result = page.getByRole("region", { name: `نتیجهٔ نمای ${label}`, exact: true });
          await result.waitFor();
          assert.ok(await result.locator("article.report-record").count() > 0);
          for (const width of [1440, 1024, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${user}/${kind}/${width}: overflow`);
            await page.screenshot({ path: `${dir}/${user}-${kind}-${width}.png`, fullPage: true });
          }
          const downloadReady = page.waitForEvent("download");
          await result.getByRole("button", { name: "خروجی CSV همهٔ هنرجویان", exact: true }).click();
          const download = await downloadReady;
          const csvPath = `${dir}/${user}-${kind}.csv`;
          await download.saveAs(csvPath);
          assert.ok((await fs.stat(csvPath)).size > 100);
          const href = await result.getByRole("link", { name: /پیش‌نمایش چاپ/ }).getAttribute("href");
          assert.ok(href);
          await page.goto(href);
          await page.getByRole("region", { name: "سند آمادهٔ چاپ" }).waitFor();
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
          await page.screenshot({ path: `${dir}/${user}-${kind}-print-mobile.png`, fullPage: true });
          await page.emulateMedia({ media: "print" });
          assert.equal(await page.locator(".education-print-controls").isVisible(), false);
          assert.equal(await page.locator(".workspace-sidebar").isVisible(), false);
          const printRows = await page.locator(".education-print-table tbody tr").count();
          assert.ok(printRows > 0);
          const firstStudent = await page.locator(".education-print-table tbody tr").first().locator("bdi").innerText();
          const pdfPath = `${dir}/${user}-${kind}.pdf`;
          await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
          verifyPDF(pdfPath, true);
          const firstPage = execFileSync("pdftotext", ["-raw", "-f", "1", "-l", "1", pdfPath, "-"], { encoding: "utf8" });
          assert.ok(firstPage.replace(/[\s\p{Cf}]/gu, "").includes(firstStudent), "The table was pushed off the first page");
          await page.emulateMedia({ media: "screen" });
          await page.evaluate(() => { (window as any).__printCalls = 0; window.print = () => { (window as any).__printCalls++; }; });
          await page.getByRole("button", { name: "به‌روزرسانی و چاپ", exact: true }).click();
          await page.waitForFunction(() => (window as any).__printCalls === 1);
          await page.route("**/reports/**/export?*", async route => {
            const response = await route.fetch();
            const payload = await response.json();
            payload.rows.total++;
            await route.fulfill({ response, json: payload });
          });
          await page.getByRole("button", { name: "دریافت دوباره", exact: true }).click();
          await page.getByText("فهرست کامل دریافت نشد؛ بازه یا فیلترها را محدودتر و دوباره دریافت کنید.", { exact: true }).waitFor();
          assert.equal(await page.getByRole("region", { name: "سند آمادهٔ چاپ" }).count(), 0);
          await page.unroute("**/reports/**/export?*");
          await page.getByRole("button", { name: "دریافت دوباره", exact: true }).click();
          await page.getByRole("region", { name: "سند آمادهٔ چاپ" }).waitFor();
          await page.route("**/reports/**/export?*", route => route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ message: "دسترسی آزمایشی بسته شد" }) }));
          await page.getByRole("button", { name: "به‌روزرسانی و چاپ", exact: true }).click();
          await page.getByText("دسترسی آزمایشی بسته شد", { exact: true }).waitFor();
          assert.equal(await page.getByRole("region", { name: "سند آمادهٔ چاپ" }).count(), 0);
          assert.equal(await page.evaluate(() => (window as any).__printCalls), 1);
          await page.unroute("**/reports/**/export?*");
        }
      } else {
        for (const kind of ["overview", "learning-overview"]) {
          const response = await page.request.get(`/api/centers/school/reports/${kind}?startsOn=2026-11-21&endsOn=2026-12-18`);
          assert.equal(response.status(), 403, `${user} accessed ${kind}`);
        }
      }
      const path = user === "demo.parent01" ? "/workspace/school/family/sara/reports" : ["manager", "roya"].includes(user) ? "/workspace/school/reports/students/sara?startsOn=2026-11-21&endsOn=2026-12-18" : "/workspace/school/reports";
      await page.goto(path);
      const link = page.getByRole("link", { name: /پیش‌نمایش چاپ/ }).first();
      await link.waitFor();
      const href = await link.getAttribute("href");
      assert.ok(href);
      for (const section of ["attendance", "learning"]) {
        const printURL = new URL(href, process.env.AREZO_TEST_WEB_URL);
        printURL.searchParams.set("section", section);
        await page.goto(printURL.toString());
        await page.getByRole("region", { name: "سند آمادهٔ چاپ" }).waitFor();
        await page.emulateMedia({ media: "print" });
        assert.equal(await page.locator(".education-print-controls").isVisible(), false);
        assert.equal(await page.locator(".workspace-sidebar").isVisible(), false);
        await page.pdf({ path: `${dir}/${user}-individual-${section}.pdf`, preferCSSPageSize: true, printBackground: true });
        verifyPDF(`${dir}/${user}-individual-${section}.pdf`, false);
        await page.emulateMedia({ media: "screen" });
      }
      await page.close();
    }
    assert.deepEqual(errors, []);
    assert.equal(blockedWrites, 0);
    await fs.writeFile(`${dir}/result.json`, JSON.stringify({ users: 4, responsiveWidths: [1440, 1024, 390], overviewPrint: true, individualPrint: true, failedRefreshDiscardsDocument: true, incompleteExportRejected: true, csv: true, pdfPageSizes: true, tableStartsOnFirstPage: true, blockedWrites, errors }, null, 2));
  } finally { await browser.close(); }
});
