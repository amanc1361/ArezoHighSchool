import { test } from "node:test";
import assert from "node:assert/strict";
import { canSeeOnlineClass, foreignCenterSection } from "../features/workspace/access.ts";

const workspace = (over: Record<string, unknown> = {}) =>
  ({
    role: "teacher",
    grants: [],
    smsAdmin: false,
    candidateGroups: false,
    onlineClass: false,
    hasFamilyLinks: false,
    ...over,
  }) as never;

test("online class: hidden until main admin enables, settings main-admin only", () => {
  // Delegated manage grant to a non-admin must not expose the section.
  assert.equal(
    canSeeOnlineClass(workspace({ grants: ["onlineclass.manage", "onlineclass.join"] })),
    false,
  );
  // Main admin sees it while disabled, to configure/enable.
  assert.equal(
    canSeeOnlineClass(
      workspace({ role: "admin", grants: ["onlineclass.manage", "onlineclass.join"] }),
    ),
    true,
  );
  // Enabled: only users with the join grant (backend requirement).
  assert.equal(canSeeOnlineClass(workspace({ onlineClass: true })), false);
  assert.equal(
    canSeeOnlineClass(workspace({ onlineClass: true, grants: ["onlineclass.join"] })),
    true,
  );
});

test("school-only sections are foreign in Mahour and vice versa", () => {
  for (const path of [
    "education",
    "instructors",
    "resources",
    "teaching",
    "enrollment",
    "attendance/daily",
    "calendar/sessions",
    "calendar/bells",
    "calendar/weekly",
    "calendar/weekly/abc",
    "calendar/publications/abc/print",
  ]) {
    assert.equal(foreignCenterSection("academy", "/workspace/academy/" + path), "school", path);
    assert.equal(foreignCenterSection("school", "/workspace/school/" + path), null, path);
  }
  assert.equal(foreignCenterSection("school", "/workspace/school/academy"), "academy");
  assert.equal(foreignCenterSection("academy", "/workspace/academy/academy"), null);
  // Shared sections stay open in both centers.
  for (const path of ["", "classroom", "attendance", "calendar", "calendar/agenda", "exams", "tuition", "account"]) {
    assert.equal(foreignCenterSection("academy", "/workspace/academy" + (path ? "/" + path : "")), null, path);
  }
});

