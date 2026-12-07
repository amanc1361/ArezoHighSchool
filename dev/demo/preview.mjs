import fs from "node:fs/promises";
import { chromium } from "../../web/node_modules/playwright-core/index.mjs";
const base = process.env.AREZO_DEMO_URL || "http://127.0.0.1:3100";
const dir = "/tmp/arezo-demo-preview";
await fs.mkdir(dir, { recursive: true });
const manifest = JSON.parse(
  await fs.readFile("/tmp/arezo-demo-scenario.sql.json", "utf8"),
);
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const pages = [];
async function open(user) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    baseURL: base,
  });
  page.setDefaultTimeout(45000);
  page.on("pageerror", (e) => console.log("PAGE ERROR " + e.message));
  await page.goto("/login/school");
  await page.getByLabel("شماره موبایل یا نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  await page.waitForURL("**/workspace/school");
  return page;
}
async function capture(page, path, name) {
  await page.goto(path);
  await page.waitForTimeout(1400);
  await page.screenshot({ path: dir + "/" + name + ".png", fullPage: true });
  const text = await page.locator("body").innerText();
  console.log(
    JSON.stringify({ name, url: page.url(), text: text.slice(-2000) }),
  );
}
try {
  const manager = await open("manager");
  await capture(manager, "/workspace/school/classroom", "courses-desktop");
  await capture(
    manager,
    "/workspace/school/teaching?year=" + manifest.year + "&tab=offerings",
    "offerings-desktop",
  );
  await capture(
    manager,
    "/workspace/school/classroom/" + manifest.courses[0].offering,
    "workbench-desktop",
  );
  await capture(
    manager,
    "/workspace/school/reports/overview",
    "attendance-overview",
  );
  await capture(
    manager,
    "/workspace/school/reports/learning-overview",
    "learning-overview",
  );
  await manager.setViewportSize({ width: 390, height: 844 });
  await capture(manager, "/workspace/school/classroom", "courses-mobile");
  const student = await open("sara");
  await capture(
    student,
    "/workspace/school/classroom/" + manifest.courses[0].offering,
    "student-workbench",
  );
  const parent = await open("demo.parent01");
  await capture(
    parent,
    "/workspace/school/family/sara/reports",
    "family-report",
  );
} finally {
  await browser.close();
}
