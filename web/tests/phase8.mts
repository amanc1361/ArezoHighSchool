import {
  chromium,
  request,
  type APIRequestContext,
  type APIResponse,
} from "playwright-core";
import { randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { educationReferences } from "./fixtures/education.mts";

const mode = process.argv[2],
  dir = process.env.EVIDENCE!,
  run = process.env.RUN_ID!,
  count = Number(process.env.CANDIDATES);
assert.match(dir, /^\/tmp\/arezo-phase8-[a-zA-Z0-9]+$/);
assert.match(run, /^p8\d+x\d+$/);
assert.ok(Number.isInteger(count) && count >= 2 && count <= 50);
const root = "/api/centers/school",
  attempts = root + "/attempts/",
  baseURL = "http://127.0.0.1:18108";
const names = Array.from({ length: count }, (_, i) => run + "u" + (i + 1));
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const save = (name: string, value: unknown) =>
  fs.writeFile(dir + "/" + name + ".json", JSON.stringify(value, null, 2));
async function login(username: string, ctx?: APIRequestContext) {
  const client = ctx ?? (await request.newContext({ baseURL, timeout: 30000 }));
  const r = await client.post("/api/session", {
    data: { username, password: "Arezo-demo-1405", center: "school" },
  });
  assert.equal(r.status(), 204, await r.text());
  return client;
}
async function prepare(client: APIRequestContext) {
  const manager = { request: client };
  const rules = await (await client.get(root + "/notifications/rules")).json();
  const rule = rules.find((r: { kind: string }) => r.kind === "exam.submitted");
  const config = await client.put(
    root + "/notifications/rules/exam.submitted",
    {
      data: {
        revision: rule.revision,
        requestId: randomUUID(),
        config: {
          ...rule.config,
          enabled: true,
          channels: ["inapp"],
          audiences: ["student"],
        },
      },
    },
  );
  assert.ok(config.ok(), await config.text());
  const refs = await educationReferences(manager.request);
  const fixtures = JSON.parse(
    await fs.readFile(
      new URL(
        "../../backend/internal/questions/testdata/formats.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const title = "پذیرش پاسخ‌برگ " + randomUUID().slice(0, 8),
    questions: { id: string; version: number }[] = [];
  for (const f of fixtures.filter((q: { kind: string }) =>
    ["single_choice", "file"].includes(q.kind),
  )) {
    const r = await manager.request.post("/api/centers/school/questions", {
      data: {
        requestId: randomUUID(),
        expectedVersion: 0,
        content: {
          kind: f.kind,
          formatVersion: 1,
          body: f.body,
          prompt: "صورت سؤال " + f.kind,
          choices: [],
          imageId: "",
          alt: "",
          courseId: refs.course.id,
          topicId: refs.topic.id,
          subject: "",
          topic: "",
          skill: title,
          source: "پذیرش",
          difficulty: "medium",
          points100: 100,
          fixedOptions: false,
        },
        structuredKey: f.key,
      },
    });
    assert.equal(r.status(), 200, await r.text());
    const q = await r.json();
    questions.push({ id: q.id, version: q.version });
  }
  function local(d: Date) {
    const ps = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const v = (type: string) => ps.find((p) => p.type === type)?.value;
    return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;
  }
  const r = await manager.request.post("/api/centers/school/exams", {
    data: {
      requestId: randomUUID(),
      expectedRevision: 0,
      content: {
        title,
        instructions: "پاسخ خود را پیش از تحویل ذخیره کنید.",
        opensLocal: local(new Date(Date.now() - 3600000)),
        closesLocal: local(new Date(Date.now() + 7200000)),
        minutes: 30,
        groups: [],
        users: names,
        questions,
        rules: {
          attempts: 2,
          shuffleQuestions: false,
          shuffleOptions: true,
          backtracking: true,
          resultMode: "manual",
          resultLocal: "",
          exceptions: [],
        },
      },
    },
  });
  assert.equal(r.status(), 200, await r.text());
  const draft = await r.json();
  const pub = await manager.request.post(
    `/api/centers/school/exams/${draft.id}/publish`,
    { data: { revision: draft.revision } },
  );
  assert.equal(pub.status(), 200, await pub.text());
  return draft.id as string;
}
type RecordAck = {
  username: string;
  id: string;
  answers: Record<string, unknown>;
  fileId: string;
  fileHash: string;
  receipt: { id: string; digest: string; submittedAt: string };
};
async function json(r: APIResponse) {
  assert.equal(r.status(), 200, await r.text());
  const data = await r.json();
  assert.ok(!JSON.stringify(data).includes("PRIVATE"));
  return data;
}
async function load() {
  const clients: APIRequestContext[] = [];
  for (const name of names) clients.push(await login(name));
  const manager = await login("manager");
  const exam = await prepare(manager);
  const records: RecordAck[] = [],
    revisions: number[] = [],
    questionIds: string[][] = [];
  const report: Record<string, unknown> = {};
  async function wave(
    label: string,
    op: (client: APIRequestContext, i: number) => Promise<void>,
  ) {
    const samples = await Promise.all(
      clients.map(async (c, i) => {
        const start = performance.now();
        try {
          await op(c, i);
          return { ms: performance.now() - start, error: "" };
        } catch (e) {
          return {
            ms: performance.now() - start,
            error: String(e).slice(0, 250),
          };
        }
      }),
    );
    const times = samples.map((s) => s.ms).sort((a, b) => a - b),
      errors = samples.filter((s) => s.error);
    const summary = {
      requests: count,
      errors: errors.length,
      errorRate: errors.length / count,
      p95ms: Number(times[Math.ceil(0.95 * count) - 1].toFixed(2)),
    };
    report[label] = { ...summary, samples };
    console.log(label, summary);
    await save("metrics", report);
    assert.equal(errors.length, 0, errors[0]?.error);
  }
  await wave("start", async (c, i) => {
    const v = await json(
      await c.post(root + "/participation/" + exam + "/start", {
        data: { requestId: randomUUID() },
      }),
    );
    assert.equal(v.questions.length, 2);
    questionIds[i] = v.questions.map((q: { id: string }) => q.id);
    revisions[i] = v.revision;
    records[i] = {
      username: names[i],
      id: v.id,
      answers: {},
      fileId: "",
      fileHash: "",
      receipt: v.receipt,
    };
  });
  async function answer(
    c: APIRequestContext,
    i: number,
    index: number,
    value: unknown,
  ) {
    const a = records[i],
      questionId = questionIds[i][index];
    const v = await json(
      await c.put(attempts + a.id, {
        data: {
          requestId: randomUUID(),
          expectedRevision: revisions[i],
          questionId,
          answer: value,
          nextPosition: index === 0 ? 1 : null,
        },
      }),
    );
    assert.deepEqual(v.answers[questionId], value);
    a.answers[questionId] = value;
    revisions[i] = v.revision;
  }
  await wave("choice", async (c, i) =>
    answer(c, i, 0, { selected: [i % 2 ? "a" : "b"] }),
  );
  await wave("upload", async (c, i) => {
    const a = records[i],
      buffer = Buffer.alloc(128 * 1024, 32);
    buffer.write("%PDF-1.4\n% synthetic " + a.username + "\n");
    buffer.write("\n%%EOF\n", buffer.length - 7);
    const f = await json(
      await c.post(
        attempts +
          a.id +
          "/files/" +
          questionIds[i][1] +
          "?requestId=" +
          randomUUID(),
        {
          headers: { "X-Arezo-Request": "candidate" },
          multipart: {
            file: { name: "sample.pdf", mimeType: "application/pdf", buffer },
          },
        },
      ),
    );
    a.fileId = f.id;
    a.fileHash = hash(buffer);
  });
  await wave("written", async (c, i) =>
    answer(c, i, 1, { text: "پاسخ " + names[i], fileIds: [records[i].fileId] }),
  );
  await wave("submit", async (c, i) => {
    const a = records[i],
      v = await json(
        await c.post(attempts + a.id + "/submit", {
          data: { revision: revisions[i] },
        }),
      );
    assert.deepEqual(v.answers, a.answers);
    assert.ok(v.receipt.id && v.receipt.digest);
    a.receipt = v.receipt;
  });
  assert.equal(new Set(records.map((a) => a.receipt.id)).size, count);
  await save("acks", records);
}
async function verify(records: RecordAck[]) {
  let answers = 0;
  for (const a of records) {
    const c = await login(a.username);
    const v = await json(await c.get(attempts + a.id));
    assert.deepEqual(v.answers, a.answers);
    assert.deepEqual(v.receipt, a.receipt);
    const file = await c.get(attempts + a.id + "/files/" + a.fileId);
    assert.equal(file.status(), 200);
    assert.equal(hash(await file.body()), a.fileHash);
    answers += Object.keys(v.answers).length;
    await c.dispose();
  }
  assert.equal(answers, count * 2);
  await save("recovered", { answers, files: count, receipts: count });
}
async function browserCheck(a: RecordAck) {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    const errors: string[] = [];
    const page = await browser.newPage({
      baseURL: "http://127.0.0.1:3128",
      reducedMotion: "reduce",
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await login(a.username, page.request);
    await page.goto("/workspace/school/attempts/" + a.id);
    await page.getByRole("heading", { name: "رسید تحویل آزمون" }).waitFor();
    await page.getByText(a.receipt.id, { exact: true }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 960 });
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      );
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          Array.from(document.images)
            .filter((img) => img.getClientRects().length)
            .map((img) => img.decode()),
        );
      });
      const full = await page.screenshot({
        fullPage: true,
        animations: "disabled",
        path: dir + "/" + mode + "-" + width + ".png",
      });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "overflow " + width,
      );
      if (mode === "after")
        assert.equal(
          hash(full),
          hash(await fs.readFile(dir + "/before-" + width + ".png")),
          "page mismatch " + width,
        );
      const png = await page.locator(".candidate-receipt").screenshot({
        animations: "disabled",
        path: dir + "/" + mode + "-receipt-" + width + ".png",
      });
      if (mode === "after")
        assert.equal(
          hash(png),
          hash(await fs.readFile(dir + "/before-receipt-" + width + ".png")),
          "visual mismatch " + width,
        );
    }
    for (const user of [names[1], "roya", "manager"]) {
      const p = await browser.newPage({ baseURL: "http://127.0.0.1:3128" });
      await login(user, p.request);
      for (const suffix of ["", "/files/" + a.fileId]) {
        const r = await p.request.get(attempts + a.id + suffix);
        assert.ok([403, 404].includes(r.status()), user + " " + r.status());
      }
      await p.goto("/workspace/school/attempts/" + a.id);
      assert.ok(!(await p.content()).includes(a.receipt.id));
      await p.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
if (mode === "load") await load();
else {
  const records: RecordAck[] = JSON.parse(
    await fs.readFile(dir + "/acks.json", "utf8"),
  );
  assert.equal(records.length, count);
  if (mode === "verify") await verify(records);
  else {
    assert.ok(["before", "after"].includes(mode));
    await browserCheck(records[0]);
  }
}
