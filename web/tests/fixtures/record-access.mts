import { request, type APIRequestContext } from "playwright-core";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import type { components } from "../../features/identity/schema.ts";

type Client = APIRequestContext;
type Tasks = components["schemas"]["TaskWorkspace"];

export async function recordAccess(
  login: (c: Client, user: string, center: string) => Promise<void>,
  sql: (statement: string) => string,
  dir: string,
) {
  const school = "/api/centers/school",
    academy = "/api/centers/academy";
  const clients: Client[] = [];
  const results: { operation: string; status: number }[] = [];
  async function actor(user: string, center = "school") {
    const client = await request.newContext({
      baseURL: "http://127.0.0.1:18109",
    });
    clients.push(client);
    if (user) await login(client, user, center);
    return client;
  }
  async function check(
    operation: string,
    c: Client,
    method: string,
    url: string,
    status: number,
    data?: object,
  ) {
    const r = await c.fetch(url, { method, data });
    results.push({ operation, status: r.status() });
    assert.equal(r.status(), status, operation + " " + method + " " + url);
    return r;
  }
  try {
    const manager = await actor("manager"),
      teacher = await actor("roya"),
      deputy = await actor("accessdeputy"),
      student = await actor("sara"),
      parent = await actor("accessparent"),
      finance = await actor("accessfinance"),
      other = await actor("academy-manager", "academy"),
      anon = await actor("");
    const denied = [teacher, deputy, student, parent, finance, other, anon];
    const catalog = school + "/education/catalog";
    const create = {
      requestId: randomUUID(),
      expectedRevision: 0,
      value: {
        id: "",
        kind: "grade",
        code: "ACCESS",
        title: "پایهٔ آزمایشی",
        active: true,
        revision: 0,
      },
    };
    const grade = await (
      await check("create grade", manager, "POST", catalog, 200, create)
    ).json();
    const edit = catalog + "/" + grade.id;
    const deletion = school + "/deletions/catalog/" + grade.id;
    const restore = deletion + "/restore";
    const update = {
      requestId: randomUUID(),
      expectedRevision: grade.revision,
      value: { ...grade, title: "پایهٔ ویرایش‌شده" },
    };
    const before = await (
      await check("preview", manager, "GET", deletion, 200)
    ).json();
    assert.equal(before.allowed, true);
    const stale = { requestId: randomUUID(), token: before.token };
    for (const c of denied) {
      const status = c === anon ? 401 : 403;
      await check("deny edit", c, "PUT", edit, status, update);
      await check("deny preview", c, "GET", deletion, status);
      await check("deny deletion", c, "DELETE", deletion, status, stale);
    }
    await check(
      "other center grade",
      other,
      "PUT",
      edit.replace(school, academy),
      404,
      update,
    );
    await check(
      "other center preview",
      other,
      "GET",
      deletion.replace(school, academy),
      404,
    );
    function gradeState() {
      return sql(`SELECT revision,active,deleted_at IS NOT NULL,title,
 (SELECT count(*) FROM education_audit WHERE center=g.center AND resource_id=g.id),
 (SELECT count(*) FROM deletion_events WHERE center=g.center AND resource='catalog' AND record_key=g.id::text)
 FROM education_catalog g WHERE center='school' AND code='ACCESS'`);
    }
    assert.equal(gradeState(), "1|t|f|پایهٔ آزمایشی|1|0");
    // Separate the right to edit from the right to delete, without changing sessions.
    sql(
      "UPDATE memberships SET grants=ARRAY['education.manage'] WHERE center='school' AND role='deputy'",
    );
    await check("grant edit", deputy, "PUT", edit, 200, update);
    await check("edit replay", deputy, "PUT", edit, 200, update);
    await check(
      "edit does not grant deletion",
      deputy,
      "DELETE",
      deletion,
      403,
      stale,
    );
    sql(
      "UPDATE memberships SET grants=ARRAY[]::text[] WHERE center='school' AND role='deputy'",
    );
    await check("edit revoked", deputy, "PUT", edit, 403, update);
    await check("obsolete preview", manager, "DELETE", deletion, 409, stale);
    assert.equal(gradeState(), "2|t|f|پایهٔ ویرایش‌شده|2|0");
    const preview = await (
      await check("fresh preview", manager, "GET", deletion, 200)
    ).json();
    const remove = { requestId: randomUUID(), token: preview.token };
    await check("soft delete", manager, "DELETE", deletion, 200, remove);
    await check("deletion replay", manager, "DELETE", deletion, 200, remove);
    await check("edit deleted grade", manager, "PUT", edit, 404, {
      ...update,
      expectedRevision: 3,
      requestId: randomUUID(),
    });
    const recover = await (
      await check(
        "restore preview",
        manager,
        "GET",
        deletion + "?action=restore",
        200,
      )
    ).json();
    assert.equal(recover.allowed, true);
    const undo = { requestId: randomUUID(), token: recover.token };
    for (const c of denied)
      await check(
        "deny restore",
        c,
        "POST",
        restore,
        c === anon ? 401 : 403,
        undo,
      );
    assert.equal(gradeState(), "3|f|t|پایهٔ ویرایش‌شده|2|1");
    await check("restore", manager, "POST", restore, 200, undo);
    await check("restore replay", manager, "POST", restore, 200, undo);
    assert.equal(gradeState(), "4|f|f|پایهٔ ویرایش‌شده|2|2");

    const root = school + "/tasks";
    async function tasks(c: Client): Promise<Tasks> {
      return (await check("task list", c, "GET", root, 200)).json();
    }
    const { people, today } = await tasks(manager);
    function person(name: string) {
      const p = people.find((p) => p.name.includes(name));
      assert.ok(p, name);
      return p.id;
    }
    const owner = person("احمدی"),
      helper = person("accessdeputy"),
      admin = person("مدیر");
    const definition = {
      action: "save",
      owner,
      helper,
      due: today,
      title: "کار آزمایشی دسترسی",
      requestId: randomUUID(),
    };
    const { id } = await (
      await check("assign task", manager, "POST", root, 200, definition)
    ).json();
    const bytes = Buffer.from("فایل ساختگی برای آزمون دسترسی");
    const note = {
      action: "note",
      id,
      revision: 1,
      requestId: randomUUID(),
      filename: "sample.txt",
      comment: "یادداشت آزمایشی",
      attachment: bytes.toString("base64"),
    };
    await check("helper uploads", deputy, "POST", root, 200, note);
    await check("upload replay", deputy, "POST", root, 200, note);
    const file = root + "/" + id + "/files/2";
    async function download(c: Client) {
      const r = await check("authorized download", c, "GET", file, 200);
      assert.deepEqual(await r.body(), bytes);
      assert.match(r.headers()["cache-control"], /no-store/);
      assert.match(r.headers()["content-disposition"], /^attachment/);
    }
    for (const c of [manager, teacher, deputy]) await download(c);
    for (const c of [student, parent, finance, other, anon])
      await check("deny file", c, "GET", file, c === anon ? 401 : 403);
    await check(
      "other center task",
      other,
      "GET",
      file.replace(school, academy),
      403,
    );
    const transfer = {
      ...definition,
      id,
      revision: 2,
      requestId: randomUUID(),
      owner: admin,
      helper: "",
    };
    for (const c of [teacher, deputy])
      await check("deny reassignment", c, "POST", root, 403, transfer);
    await check("transfer to manager", manager, "POST", root, 200, transfer);
    for (const c of [teacher, deputy]) {
      assert.ok(!(await tasks(c)).items.some((t) => t.id === id));
      await check("old file link", c, "GET", file, 403);
      await check("deny new note", c, "POST", root, 403, {
        ...note,
        revision: 3,
        requestId: randomUUID(),
      });
      await check("deny status change", c, "POST", root, 403, {
        action: "move",
        status: "done",
        id,
        revision: 3,
        requestId: randomUUID(),
      });
    }
    await download(manager);
    assert.equal(
      sql(`SELECT t.revision,t.status,t.helper_id IS NULL,a.username,
 (SELECT count(*) FROM task_changes n WHERE n.center=t.center AND n.task_id=t.id),
 (SELECT count(attachment) FROM task_changes n WHERE n.center=t.center AND n.task_id=t.id)
 FROM center_tasks t JOIN accounts a ON a.id=t.owner_id WHERE t.center='school' AND t.title='کار آزمایشی دسترسی'`),
      "3|todo|t|manager|3|1",
    );
    await check(
      "no file on reassignment",
      manager,
      "GET",
      root + "/" + id + "/files/3",
      403,
    );
    await check("plain note", manager, "POST", root, 200, {
      id,
      action: "note",
      comment: "یادداشت بدون پیوست",
      revision: 3,
      requestId: randomUUID(),
    });
    const emptyFile = root + "/" + id + "/files/4";
    await check("no file on plain note", manager, "GET", emptyFile, 403);
    assert.equal(
      sql(
        "SELECT count(*) FROM task_changes WHERE center='school' AND revision=4 AND attachment IS NULL",
      ),
      "1",
    );
    // Simulate the zero-byte representation persisted by older versions in the isolated fixture.
    sql(
      "UPDATE task_changes SET attachment=''::bytea WHERE center='school' AND revision=4 AND action='note' AND filename=''",
    );
    await check("legacy empty file", manager, "GET", emptyFile, 403);
    await download(manager);
    await fs.writeFile(dir + "/task-id.txt", id);
    console.log(
      results.length,
      "record checks passed; grade audit, deletion history and task attachment verified",
    );
  } finally {
    await fs.writeFile(
      dir + "/record-access.json",
      JSON.stringify(results, null, 2),
    );
    await Promise.all(clients.map((c) => c.dispose()));
  }
}
