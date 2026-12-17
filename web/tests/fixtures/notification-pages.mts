import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import type { Page } from "playwright-core";

export async function checkNotificationPages(
  admin: Page,
  student: Page,
  center: string,
) {
  assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
  assert.equal(process.env.AREZO_NOTIFICATION_ACCEPTANCE, "true");
  assert.match(center, /^workshop-[0-9a-f-]{36}$/);
  const db = process.env.DATABASE_URL?.match(
    /^postgres:\/\/postgres:builder-isolated@127\.0\.0\.1:15439\/(arezo_phase6_notifications_\d+_\d+)\?sslmode=disable$/,
  )?.[1];
  assert.ok(db);
  const root = "/api/centers/" + center + "/notifications";
  const inbox = await (await student.request.get(root + "/inbox")).json();
  assert.equal(inbox.total, 1);
  const id = inbox.items[0].id;
  assert.match(id, /^[a-f0-9-]{36}$/);
  // Only completed in-app rows. Nothing is queued for a worker or SMS provider.
  const seeded = execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "arezo-builder-acceptance-db",
      "psql",
      "-XAtq",
      "-U",
      "postgres",
      "-d",
      db,
      "-v",
      "ON_ERROR_STOP=1",
    ],
    {
      encoding: "utf8",
      input: `
    WITH recipient AS (
      SELECT d.account_id FROM notification_deliveries d JOIN notification_events e ON d.event_id=e.id
      WHERE d.id='${id}' AND e.center='${center}' AND d.audience='student'
    ), events AS (
      INSERT INTO notification_events(center,kind,source_key,entity_id,rule_revision,config,expanded)
      SELECT '${center}', 'enrollment.changed', 'page-'||n,gen_random_uuid(),1,'{}',true
      FROM generate_series(1,60) n RETURNING id,source_key
    ), targets AS (
      INSERT INTO notification_targets(event_id,account_id,audience)
      SELECT id,account_id,'student' FROM events CROSS JOIN recipient RETURNING event_id,account_id
    ), deliveries AS (
      INSERT INTO notification_deliveries(event_id,account_id,audience,channel,state,title,body,due_at,expires_at)
      SELECT id,account_id,'student','inapp','available','پیام آزمایشی '||substring(source_key from 6),
        'بررسی صفحه‌بندی صندوق هنرجو',now(),now()+interval '1 day'
      FROM targets JOIN events ON id=event_id RETURNING id
    ) SELECT count(*) FROM deliveries;`,
    },
  );
  assert.equal(seeded.trim(), "60");
  const path = "/workspace/" + center + "/sms";
  const nav = (p: Page, at = "بالای") =>
    p.getByRole("navigation", { name: "صفحه‌بندی " + at + " فهرست" });
  const next = (p: Page, at?: string) =>
    nav(p, at).getByRole("button", { name: "صفحهٔ بعد" });
  const previous = (p: Page) =>
    nav(p).getByRole("button", { name: "صفحهٔ قبل" });
  async function checkRows(
    p: Page,
    range: string,
    count: number,
    focus = true,
  ) {
    const summary = p.getByText(range, { exact: true });
    await summary.waitFor();
    assert.equal(await p.locator("li[data-state]").count(), count);
    if (focus) {
      await p.waitForFunction(
        (text) => document.activeElement?.textContent === text,
        range,
      );
      assert.ok(
        await summary.evaluate(
          (el) =>
            el.getBoundingClientRect().top >= 0 &&
            el.getBoundingClientRect().bottom < innerHeight - 80,
        ),
      );
    }
  }
  async function shot(p: Page, name: string) {
    await p.evaluate(() => document.fonts.ready);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.screenshot({
      path: "../.impeccable/review/notification-pages-" + name + ".png",
      animations: "disabled",
    });
  }
  await admin.goto(path + "?view=deliveries");
  await checkRows(admin, "۱ تا ۳۰ از ۷۲ ارسال", 30, false);
  assert.ok(await previous(admin).isDisabled());
  await next(admin).press("Enter");
  await checkRows(admin, "۳۱ تا ۶۰ از ۷۲ ارسال", 30);
  await shot(admin, "desktop");
  await next(admin, "پایین").click();
  await checkRows(admin, "۶۱ تا ۷۲ از ۷۲ ارسال", 12);
  assert.ok(await next(admin).isDisabled());
  await previous(admin).click();
  await checkRows(admin, "۳۱ تا ۶۰ از ۷۲ ارسال", 30);
  await admin.locator("#delivery-channel").selectOption("sms");
  await checkRows(admin, "۶ ارسال", 6, false);
  assert.equal(await nav(admin).count(), 0);
  await student.setViewportSize({ width: 320, height: 740 });
  await student.goto(path);
  await student
    .getByRole("button", { name: "خوانده‌نشده‌ها", exact: true })
    .click();
  await checkRows(student, "۱ تا ۳۰ از ۶۱ اعلان", 30, false);
  const titles = () => student.locator("li[data-state] h3").allTextContents();
  const first = await titles();
  await next(student).click();
  await checkRows(student, "۳۱ تا ۶۰ از ۶۱ اعلان", 30);
  const second = await titles();
  assert.equal(new Set([...first, ...second]).size, 60);
  await shot(student, "small");
  await next(student).click();
  await checkRows(student, "۶۱ تا ۶۱ از ۶۱ اعلان", 1);
  await student
    .getByRole("button", { name: "علامت‌گذاری به‌عنوان خوانده‌شده" })
    .click();
  await checkRows(student, "۳۱ تا ۶۰ از ۶۰ اعلان", 30);
  assert.deepEqual(await titles(), second);
  assert.ok(await next(student).isDisabled());
  await student.setViewportSize({ width: 390, height: 844 });
  await shot(student, "mobile");
}
