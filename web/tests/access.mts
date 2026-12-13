import { recordAccess } from "./fixtures/record-access.mts";
import { chromium, request, type APIRequestContext } from "playwright-core";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const db = process.env.ACCESS_DB!,
  dir = process.env.EVIDENCE!,
  mode = process.argv[2];
assert.match(db, /^arezo_access_\d+_\d+$/);
assert.match(dir, /^\/tmp\/arezo-access-[a-zA-Z0-9]+$/);
assert.equal(
  process.env.DATABASE_URL,
  "postgres://postgres:builder-isolated@127.0.0.1:15439/" +
    db +
    "?sslmode=disable",
);
const api = "http://127.0.0.1:18109",
  web = "http://127.0.0.1:3129";
const cases = [
  ["manager", "school", "admin"],
  ["roya", "school", "teacher"],
  ["sara", "school", "student"],
  ["accessparent", "school", "guardian"],
  ["accessdeputy", "school", "deputy"],
  ["accessfinance", "school", "accessfinance"],
  ["roya", "academy", "student"],
  ["academy-manager", "academy", "admin"],
] as const;
const all = cases.map((c) => c[2]);
const admin = ["admin"],
  teaching = ["admin", "teacher"],
  learning = [...teaching, "student"];
// Expected policy is independent of the grants returned by the workspace.
const checks: [string, string, string[]][] = [
  ["members", "members", admin],
  ["education", "education/years", admin],
  [
    "instructors",
    "education/instructors?yearId=00000000-0000-4000-8000-000000000001",
    admin,
  ],
  ["resources", "education/resource-definitions?kind=space-type", admin],
  [
    "teaching",
    "education/classes?yearId=00000000-0000-4000-8000-000000000001",
    admin,
  ],
  ["enrollment", "enrollment/years", admin],
  ["guardians", "guardians/context", admin],
  ["sms", "notifications/inbox", all],
  ["", "notifications/rules", admin],
  ["", "notifications/deliveries", admin],
  ["questions", "questions", admin],
  ["exams", "exams", ["student", "admin"]],
  ["marking", "marking", admin],
  ["reviewing", "reviewing", admin],
  ["regrading", "regrading", admin],
  ["analysis", "exam-analysis", admin],
  ["calendar", "calendar/years", admin],
  [
    "calendar/sessions",
    "session-drafts?yearId=00000000-0000-4000-8000-000000000001",
    admin,
  ],
  ["calendar/bells", "bell-patterns/years", admin],
  ["calendar/weekly", "weekly-plans/years", admin],
  ["calendar/agenda", "calendar-agenda/context", learning],
  ["attendance", "attendance/context", teaching],
  ["classroom", "classroom", learning],
  ["reports", "reports/context", learning],
  ["deletions", "deletions?resource=members", admin],
  ["tasks", "tasks", [...teaching, "deputy"]],
  ["tuition", "tuition", ["admin", "student", "accessfinance"]],
];
async function login(c: APIRequestContext, username: string, center: string) {
  const r = await c.post("/api/session", {
    data: { username, center, password: "Arezo-demo-1405" },
  });
  assert.equal(r.status(), 204, await r.text());
}
const mismatches: string[] = [];
const rows: {
  user: string;
  center: string;
  path: string;
  expected: boolean;
  status: number;
}[] = [];
async function check(
  client: APIRequestContext,
  user: string,
  center: string,
  path: string,
  expected: boolean,
) {
  const res = await client.get(path);
  rows.push({ user, center, path, expected, status: res.status() });
  if (expected ? res.status() !== 200 : ![401, 403].includes(res.status()))
    mismatches.push([user, center, path, expected, res.status()].join(" "));
}
async function matrix() {
  for (const [user, center, role] of cases) {
    const c = await request.newContext({ baseURL: api });
    await login(c, user, center);
    const root = "/api/centers/" + center + "/";
    const data = await (await c.get(root + "workspace")).json();
    assert.equal(data.role, role);
    assert.equal(data.hasFamilyLinks, false);
    for (const [, path, roles] of checks)
      await check(c, user, center, root + path, roles.includes(role));
    await check(c, user, center, "/api/sms/settings", user === "manager");
    await check(c, user, center, "/api/site/draft", user === "manager");
    await check(
      c,
      user,
      center,
      root + "group-policy",
      center === "academy" && role === "admin",
    );
    for (const path of [
      "workspace",
      "attendance/context",
      "notifications/inbox",
      "tuition",
      "tasks",
      "members",
    ])
      await check(
        c,
        user,
        center,
        "/api/centers/" +
          (center === "academy" ? "school" : "academy") +
          "/" +
          path,
        false,
      );
    await c.dispose();
  }
  const anon = await request.newContext({ baseURL: api });
  for (const path of new Set(checks.map((c) => c[1])))
    await check(
      anon,
      "anonymous",
      "school",
      "/api/centers/school/" + path,
      false,
    );
  await anon.dispose();
  await fs.writeFile(dir + "/access.json", JSON.stringify(rows, null, 2));
  console.log(rows.length, "API checks", mismatches);
  assert.equal(mismatches.length, 0);
}
if (mode === "api") {
  await matrix();
  await recordAccess(login, fixture, dir);
}

function fixture(sql: string) {
  return execFileSync(
    "docker",
    [
      "exec",
      "arezo-builder-acceptance-db",
      "psql",
      "-X",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      db,
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();
}
async function browserChecks() {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    for (const [user, center, role] of cases) {
      const page = await browser.newPage({
        baseURL: web,
        viewport: { width: 1440, height: 1000 },
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await login(page.request, user, center);
      const root = "/workspace/" + center;
      await page.goto(root);
      const directory = page.locator(".dashboard-directory");
      await directory.waitFor();
      const actual = await directory
        .locator("a")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")!));
      const expected = checks
        .filter(([path, , roles]) => path && roles.includes(role))
        .map(([path]) => root + "/" + path);
      if (role === "guardian") expected.push(root + "/family");
      if (user === "manager") expected.push(root + "/site");
      if (user === "academy-manager") expected.push(root + "/groups");
      assert.deepEqual(actual.sort(), expected.sort(), user + " " + center);
      assert.equal(
        await page.locator('.workspace-sidebar a[href$="/sms"]').count(),
        1,
      );
      const primary = await page
        .locator(".dashboard-welcome a")
        .getAttribute("href");
      assert.ok(primary && actual.includes(primary));
      if (role === "accessfinance") assert.equal(primary, root + "/tuition");
      if (role === "deputy") assert.equal(primary, root + "/tasks");
      if (role === "guardian") assert.equal(primary, root + "/family");
      for (const width of user === "manager"
        ? [1440, 1024, 768, 320, 390]
        : [1440, 390]) {
        await page.setViewportSize({ width, height: 960 });
        await page.evaluate(() => document.fonts.ready);
        if (expected.length > 6) {
          const field = directory.getByRole("searchbox");
          assert.ok(
            await field.evaluate((el) => {
              const style = getComputedStyle(el);
              const icon = el.previousElementSibling!.getBoundingClientRect();
              const start =
                el.getBoundingClientRect().right -
                parseFloat(style.paddingInlineStart);
              return (
                start < icon.left && parseFloat(style.paddingInlineEnd) >= 44
              );
            }),
            "search text must clear both controls",
          );
        }
        await page.screenshot({
          fullPage: true,
          animations: "disabled",
          path: dir + "/" + center + "-" + role + "-" + width + ".png",
        });
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      assert.equal(
        await page.locator(`.dashboard-shortcuts a[href="${primary}"]`).count(),
        0,
      );
      if (expected.length > 6) {
        const search = directory.getByRole("searchbox");
        await search.fill("پيامك");
        await directory.getByText("۱ بخش پیدا شد").waitFor();
        assert.equal(
          await directory.locator("a").getAttribute("href"),
          root + "/sms",
        );
        if (user === "manager") {
          await page.screenshot({ path: dir + "/school-admin-search.png" });
        }
        await search.press("Escape");
        assert.equal(await directory.locator("a").count(), expected.length);
        await search.fill("بخش ناموجود");
        await directory.getByText(/بخشی پیدا نشد/).waitFor();
        assert.equal(await directory.locator("a").count(), 0);
        await directory
          .getByRole("button", { name: "پاک کردن جست‌وجو" })
          .click();
        assert.ok(await search.evaluate((el) => document.activeElement === el));
        assert.equal(await directory.locator("a").count(), expected.length);
      }
      if (role === "teacher") {
        const childPath = "/api/centers/school/family/children";
        async function verifyFamily(active: boolean) {
          await page.reload();
          await directory.waitFor();
          assert.equal(
            await directory.locator('a[href$="/family"]').count(),
            Number(active),
          );
          const r = await page.request.get(childPath);
          assert.equal(r.status(), 200);
          assert.equal((await r.json()).total, Number(active));
        }
        await verifyFamily(false);
        fixture(
          "UPDATE guardian_links SET ends_on=current_date+10 WHERE center='school'",
        );
        await verifyFamily(true);
        fixture(
          "UPDATE memberships SET active=false WHERE center='school' AND role='student'",
        );
        await verifyFamily(false);
        fixture(
          "UPDATE memberships SET active=true WHERE center='school' AND role='student'",
        );
        await verifyFamily(true);
        fixture("UPDATE guardian_links SET active=false WHERE center='school'");
        await verifyFamily(false);
      }
      if (role === "deputy") {
        const path = "/api/centers/school/tuition";
        fixture(
          "UPDATE memberships SET grants=ARRAY['finance.view'] WHERE center='school' AND role='deputy'",
        );
        assert.equal((await page.request.get(path)).status(), 200);
        await page.reload();
        await directory.locator('a[href$="/tuition"]').waitFor();
        fixture(
          "UPDATE memberships SET grants=ARRAY[]::text[] WHERE center='school' AND role='deputy'",
        );
        assert.equal((await page.request.get(path)).status(), 403);
        await page.reload();
        await directory.waitFor();
        assert.equal(await directory.locator('a[href$="/tuition"]').count(), 0);
        fixture(
          "UPDATE memberships SET active=false WHERE center='school' AND role='deputy'",
        );
        for (const resource of ["workspace", "notifications/inbox", "tasks"]) {
          const res = await page.request.get("/api/centers/school/" + resource);
          assert.equal(res.status(), 403, resource);
        }
      }
      if (role === "accessfinance") {
        const finance = "/api/centers/school/tuition";
        assert.equal((await page.request.get(finance)).status(), 200);
        fixture(
          "DELETE FROM role_permissions WHERE role='accessfinance' AND permission='finance.view'",
        );
        assert.equal((await page.request.get(finance)).status(), 403);
        await page.reload();
        await directory.waitFor();
        assert.equal(await directory.locator('a[href$="/tuition"]').count(), 0);
        await page.goto(root + "/tuition");
        await page
          .getByText("به اطلاعات مالی این مرکز دسترسی ندارید.")
          .waitFor();
      }
      if (user === "manager" || role === "teacher") {
        const id = await fs.readFile(dir + "/task-id.txt", "utf8");
        await page.goto(root + "/tasks?task=" + id);
        const link = page.getByRole("link", {
          name: "sample.txt",
          exact: true,
        });
        if (user === "manager") {
          await link.waitFor();
          assert.equal(await page.locator('a[href*="/files/"]').count(), 1);
          const downloaded = page.waitForEvent("download");
          await link.click();
          const file = await downloaded;
          assert.equal(file.suggestedFilename(), "sample.txt");
          assert.equal(
            await fs.readFile(await file.path(), "utf8"),
            "فایل ساختگی برای آزمون دسترسی",
          );
        } else {
          await page.getByText("این کار در دسترس شما نیست.").waitFor();
          assert.equal(await link.count(), 0);
          assert.equal(await page.getByText("یادداشت آزمایشی").count(), 0);
        }
      }
      assert.deepEqual(errors, []);
      console.log(user, center, "OK", actual.length);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
if (mode === "browser") await browserChecks();
