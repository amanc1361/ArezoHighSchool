import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Page } from "playwright-core";
import type { components } from "../../features/identity/schema.ts";

type Detail = components["schemas"]["AttendanceDetail"];
export async function checkAttendanceLead(
  admin: Page,
  first: Page,
  second: Page,
  endpoint: string,
  capture: (p: Page, state: string) => Promise<void>,
) {
  const path = endpoint.replace("/api/centers/", "/workspace/");
  async function read(p: Page): Promise<Detail> {
    const response = await p.request.get(endpoint);
    assert.ok(response.ok(), await response.text());
    return response.json();
  }
  const original = await read(first);
  assert.equal(original.notice?.kind, "attendance.finalized");
  assert.equal(
    original.notice.counts.reduce((n, r) => n + r.count, 0),
    12,
  );
  assert.ok(
    original.notice.counts.some(
      (r) => r.channel === "sms" && r.state === "simulated",
    ),
  );
  assert.ok(
    original.notice.counts.some(
      (r) => r.channel === "inapp" && r.state === "available",
    ),
  );
  assert.deepEqual(original.instructors, []);
  await first.goto(path);
  const summary = first.getByRole("region", { name: "وضعیت اطلاع‌رسانی" });
  await summary.getByText("پیامک", { exact: true }).waitFor();
  await summary.getByText("اعلان داخل برنامه", { exact: true }).waitFor();
  assert.ok(!(await summary.innerText()).includes("PRIVATE"));
  await capture(first, "attendance-summary");
  const reopen = await admin.request.post(endpoint, {
    data: {
      action: "reopen",
      expectedRevision: original.session.revision,
      requestId: randomUUID(),
      reason: "بازبینی دبیر مسئول",
    },
  });
  assert.equal(reopen.status(), 200, await reopen.text());
  const current = await read(admin);
  assert.equal(current.notice?.kind, "attendance.reopened");
  assert.equal(current.notice.captured, false);
  assert.equal(current.instructors.length, 3);
  const lead = current.instructors.find((i) => i.name === "دبیر اول کارگاه")!;
  const next = current.instructors.find((i) => i.name === "دبیر دوم کارگاه")!;
  const cmd = {
    action: "assign",
    expectedRevision: current.session.revision,
    requestId: randomUUID(),
    leadId: lead.id,
    marks: [],
    reason: "",
    outcome: "",
  };
  assert.equal(
    (await first.request.post(endpoint, { data: cmd })).status(),
    403,
  );
  assert.equal(
    (
      await admin.request.post(endpoint, {
        data: { ...cmd, leadId: randomUUID() },
      })
    ).status(),
    422,
  );
  await admin.goto(path);
  await admin.getByRole("button", { name: "تعیین مسئول", exact: true }).click();
  await admin.getByLabel("مسئول ثبت جلسه").selectOption(lead.id);
  await capture(admin, "assign-lead");
  const submitted = admin.waitForResponse(
    (r) => r.url().endsWith(endpoint) && r.request().method() === "POST",
  );
  await admin.getByRole("button", { name: "ثبت مسئول", exact: true }).click();
  const saved = await submitted;
  assert.equal(saved.status(), 200, await saved.text());
  await admin.getByRole("button", { name: "تغییر مسئول" }).waitFor();
  assert.equal(
    (
      await admin.request.post(endpoint, {
        data: saved.request().postDataJSON(),
      })
    ).status(),
    200,
  );
  const assigned = await read(first);
  assert.equal(assigned.session.revision, current.session.revision + 1);
  assert.equal(assigned.session.canRecord, true);
  assert.equal(assigned.notice, null);
  assert.equal((await read(second)).session.canRecord, false);
  const write = {
    action: "save",
    expectedRevision: assigned.session.revision,
    requestId: randomUUID(),
    marks: [
      {
        accountId: assigned.students.items[0].accountId,
        status: "present",
        lateMinutes: 0,
        note: "",
      },
    ],
  };
  assert.equal(
    (await second.request.post(endpoint, { data: write })).status(),
    403,
  );
  assert.equal(
    (
      await admin.request.post(endpoint, { data: { ...cmd, leadId: next.id } })
    ).status(),
    409,
  );
  assert.equal(
    (
      await admin.request.post(endpoint, {
        data: {
          ...cmd,
          expectedRevision: assigned.session.revision,
          leadId: next.id,
        },
      })
    ).status(),
    200,
  );
  const transferred = await read(first);
  assert.equal(transferred.session.canRecord, false);
  assert.equal(transferred.session.leadName, next.name);
  assert.equal((await read(second)).session.canRecord, true);
  assert.equal(
    (
      await first.request.post(endpoint, {
        data: { ...write, expectedRevision: transferred.session.revision },
      })
    ).status(),
    403,
  );
  assert.equal(
    (
      await second.request.post(endpoint, {
        data: { ...write, expectedRevision: transferred.session.revision },
      })
    ).status(),
    200,
  );
}
