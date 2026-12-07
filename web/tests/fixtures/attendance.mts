import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
export async function attendanceAcceptance(page: Page, publication: string) {
  assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
  assert.match(publication, /^[0-9a-f-]{36}$/);
  // Historical fixture only: never change the runtime clock or user database.
  const sql = `WITH source AS (SELECT * FROM calendar_published_sessions WHERE center='school' AND publication_id='${publication}' LIMIT 1), inserted AS (
 INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot)
 SELECT center,publication_id,year_id,gen_random_uuid(),offering_id,class_id,space_id,current_date-2,480,540,60,((current_date-2)+time '08:00') AT TIME ZONE 'Asia/Tehran',((current_date-2)+time '09:00') AT TIME ZONE 'Asia/Tehran',lesson_kind,snapshot FROM source RETURNING id
 ) SELECT id FROM inserted;`;
  const run = (input: string) =>
    execFileSync(
      "docker",
      [
        "compose",
        "-p",
        "arezo-attendance-acceptance",
        "-f",
        "compose.yaml",
        "-f",
        "/tmp/arezo-session-acceptance.compose.yaml",
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "arezo",
        "-d",
        "arezo",
        "-At",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { input, encoding: "utf8", env: { ...process.env, WEB_PORT: "3110" } },
    ).trim();
  const id = run(sql).split("\n")[0];
  assert.match(id, /^[0-9a-f-]{36}$/);
  run(`INSERT INTO calendar_published_instructors SELECT center,'${id}',year_id,instructor_id,account_id FROM calendar_published_instructors WHERE center='school' AND session_id=(SELECT id FROM calendar_published_sessions WHERE publication_id='${publication}' AND id<>'${id}' LIMIT 1);
 INSERT INTO calendar_published_students SELECT center,'${id}',account_id FROM calendar_published_students WHERE center='school' AND session_id=(SELECT id FROM calendar_published_sessions WHERE publication_id='${publication}' AND id<>'${id}' LIMIT 1);`);
  const root = "/workspace/school/attendance";
  await page.goto(root);
  await page.getByRole("link", { name: "دفتر جلسه ←" }).first().waitFor();
  await page.goto(root + "/" + id);
  const row = page.locator(".attendance-student");
  await row.waitFor();
  await row.locator("select").selectOption("late");
  await row.locator('input[type="number"]').fill("7");
  await row.locator("summary").click();
  await row.locator("textarea").fill("تأخیر با اطلاع دفتر");
  await page
    .getByRole("button", { name: "ذخیرهٔ حضور و غیاب", exact: true })
    .click();
  await page.getByText("تغییرات دفتر ثبت شد.", { exact: true }).waitFor();
  assert.equal(await row.locator("select").inputValue(), "late");
  await page.screenshot({
    path: "/tmp/arezo-publications/attendance-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.screenshot({
    path: "/tmp/arezo-publications/attendance-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "بررسی نهایی‌سازی جلسه", exact: true })
    .click();
  await page
    .getByLabel("دلیل و توضیح عملیات", { exact: true })
    .fill("جلسه طبق برنامه برگزار شد");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "نهایی‌سازی دفتر", exact: true })
    .click();
  await page.getByText("نهایی شده", { exact: true }).waitFor();
  assert.equal(await row.locator("select").isDisabled(), true);
  await page
    .getByRole("button", { name: "بازگشایی برای اصلاح", exact: true })
    .click();
  await page
    .getByLabel("دلیل و توضیح عملیات", { exact: true })
    .fill("اصلاح ثبت دفتر با تأیید مدیر");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "بازگشایی دفتر", exact: true })
    .click();
  await page.getByText("دفتر باز", { exact: true }).waitFor();
  const teacher = await page
    .context()
    .browser()!
    .newPage({ baseURL: process.env.AREZO_TEST_WEB_URL });
  await teacher.goto("/login/school");
  await teacher.getByLabel("شماره موبایل یا نام کاربری").fill("roya");
  await teacher.getByLabel("رمز عبور", { exact: true }).fill("Arezo-demo-1405");
  await teacher.getByRole("button", { name: "ورود", exact: true }).click();
  await teacher.waitForURL("**/workspace/school");
  await teacher.goto(root + "/" + id);
  await teacher.locator(".attendance-student").waitFor();
  assert.equal(
    await teacher.locator(".attendance-student select").isEnabled(),
    true,
  );
  assert.equal(
    (
      await teacher.request.post("/api/centers/school/attendance/" + id, {
        data: {
          requestId: crypto.randomUUID(),
          expectedRevision: 3,
          action: "reopen",
          outcome: "",
          reason: "بدون اختیار",
          marks: [],
        },
      })
    ).status(),
    403,
  );
  await teacher.close();
  await page.goto("/workspace/school/calendar/publications/" + publication);
}
