"use client";
import { useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import type { components } from "../identity/schema";
import { CatalogPicker } from "../education/CatalogPicker";
import { FormatFields } from "./formats/Fields";
import {
  fromVersion,
  encode,
  kinds,
  defaults,
  cents,
  previewBody,
  type Draft,
  type Kind,
} from "./formats";
type S = components["schemas"];
type Batch = S["QuestionWordBatch"];
type Command = S["QuestionCommand"];
type Selection = S["QuestionWordSelection"];
async function checked(r: Response) {
  if (!r.ok) {
    const p = await r.json().catch(() => null);
    throw Error(
      p?.message || p?.detail || "عملیات انجام نشد؛ دوباره تلاش کنید.",
    );
  }
  return r;
}
export function WordDownload({
  center,
  questions,
}: {
  center: string;
  questions: Selection[];
}) {
  const [busy, B] = useState(false),
    [message, M] = useState("");
  async function download(mode: S["QuestionWordExport"]["mode"]) {
    B(true);
    M("");
    try {
      const r = await checked(
        await fetch(
          `/api/centers/${encodeURIComponent(center)}/question-word/export`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode, questions }),
          },
        ),
      );
      const url = URL.createObjectURL(await r.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = `arezo-${mode}.docx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      M((e as Error).message);
    } finally {
      B(false);
    }
  }
  return (
    <section className="stack" aria-label="خروجی Word">
      <p>
        نسخهٔ دانش‌آموز بدون کلید است. دریافت کلید، راهنمای تصحیح و قالب تألیف به
        اختیار مشاهدهٔ پاسخ‌ها نیاز دارد.
      </p>
      <div className="question-actions">
        {(
          [
            ["candidate", "نسخهٔ دانش‌آموز"],
            ["key", "کلید پاسخ"],
            ["guide", "راهنمای تصحیح"],
            ["author", "قالب قابل ویرایش"],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            disabled={busy || questions.length === 0}
            onClick={() => download(mode)}
          >
            {label}
          </button>
        ))}
      </div>
      <p role="status">{message}</p>
    </section>
  );
}
function RowEditor({
  id,
  row,
  index,
  change,
}: {
  id: string;
  row: S["QuestionWordRow"];
  index: number;
  change: (c: Command) => void;
}) {
  const c = row.command,
    [draft, D] = useState<Draft>(() =>
      fromVersion(c.content, c.key, c.structuredKey),
    ),
    [points, P] = useState(String(c.content.points100 / 100)),
    [formatError, E] = useState(""),
    [expanded, Expanded] = useState(index === 0);
  function format(d: Draft, p = points) {
    D(d);
    try {
      const total = cents(p);
      const v = encode(d, total);
      E("");
      change({
        ...c,
        content: {
          ...c.content,
          kind: d.kind,
          formatVersion: 1,
          points100: total,
          body: v.body,
          choices: [],
        },
        structuredKey: v.key,
      });
    } catch (e) {
      E((e as Error).message);
      change({
        ...c,
        content: {
          ...c.content,
          kind: d.kind,
          points100: 0,
          body: previewBody(d),
        },
        structuredKey: kinds[d.kind].family === "choice" ? { correct: d.correct } : c.structuredKey,
      });
    }
  }
  const image = (s: string) =>
    `data:image/${s.startsWith("/9j") ? "jpeg" : "png"};base64,${s}`;
  return (
    <details id={id} className="question-word-row" open={expanded} onToggle={(e) => Expanded(e.currentTarget.open)}>
      <summary>
        سؤال {row.number.toLocaleString("fa")} —{" "}
        {c.content.prompt.slice(0, 80)}
        {row.issues?.length > 0 && <span className="qw-badge qw-badge-warn">نیازمند بازبینی</span>}
        <span className="qw-badges">
          <span className="qw-badge">{c.content.kind === "essay" ? "تشریحی" : "تستی"}</span>
          <span className="qw-badge">سطح: {{ easy: "آسان", medium: "متوسط", hard: "دشوار" }[c.content.difficulty] || c.content.difficulty}</span>
          <span className="qw-badge">بارم: {(c.content.points100 / 100).toLocaleString("fa")}</span>
          {c.content.subject && <span className="qw-badge">درس: {c.content.subject}</span>}
          {c.content.topic && <span className="qw-badge">مبحث: {c.content.topic}</span>}
          {c.content.source && <span className="qw-badge">منبع: {c.content.source}</span>}
        </span>
      </summary>
      {expanded && <div className="stack">
        {row.issues?.length > 0 && (
          <ul>
            {row.issues.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        )}
        {row.reference && (
          <aside>
            <strong>{row.reference.title}</strong>
            <p className="question-word-text">{row.reference.text}</p>
            {row.referenceImage && (
              <img
                src={image(row.referenceImage)}
                alt={row.reference.alt}
                className="question-word-image"
              />
            )}
            <p>
              اصلاح مرجع و تصویر در فایل Word و بارگذاری دوباره انجام می‌شود.
            </p>
          </aside>
        )}
        {row.image && (
          <img
            src={image(row.image)}
            alt={c.content.alt}
            className="question-word-image"
          />
        )}
        {row.image && <label>توضیح تصویر<input value={c.content.alt} maxLength={2000} onChange={(e) => change({ ...c, content: { ...c.content, alt: e.target.value } })} /></label>}
        <label>
          صورت سؤال
          <textarea
            aria-label="صورت سؤال"
            required
            maxLength={20000}
            value={c.content.prompt}
            onChange={(e) =>
              change({
                ...c,
                content: { ...c.content, prompt: e.target.value },
              })
            }
          />
        </label>
        <label>
          نوع سؤال
          <select
            value={draft.kind}
            onChange={(e) =>
              format(defaults(e.target.value as Kind, c.content.points100))
            }
          >
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          بارم سؤال
          <input
            inputMode="decimal"
            required
            value={points}
            onChange={(e) => {
              P(e.target.value);
              format(draft, e.target.value);
            }}
          />
        </label>
        <label>
          مهارت
          <input
            required
            value={c.content.skill}
            onChange={(e) =>
              change({ ...c, content: { ...c.content, skill: e.target.value } })
            }
          />
        </label>
        <label>
          دشواری
          <select
            value={c.content.difficulty}
            onChange={(e) =>
              change({
                ...c,
                content: {
                  ...c.content,
                  difficulty: e.target.value as "easy" | "medium" | "hard",
                },
              })
            }
          >
            <option value="easy">آسان</option>
            <option value="medium">متوسط</option>
            <option value="hard">دشوار</option>
          </select>
        </label>
        <FormatFields
          value={draft}
          onChange={(p) => format({ ...draft, ...p })}
        />
        {formatError && <p role="alert">{formatError}</p>}
        <label>درس<input value={c.content.subject || ""} maxLength={300} onChange={(e) => change({ ...c, content: { ...c.content, subject: e.target.value } })} /></label>
        <label>مبحث<input value={c.content.topic || ""} maxLength={300} onChange={(e) => change({ ...c, content: { ...c.content, topic: e.target.value } })} /></label>
        <label>منبع سؤال<input value={c.content.source} maxLength={2000} onChange={(e) => change({ ...c, content: { ...c.content, source: e.target.value } })} /></label>
      </div>}
    </details>
  );
}
function reviewProblems(batch: Batch) {
  return batch.payload.rows.flatMap((row, index) => {
    const c = row.command.content;
    let message = "";
    if (!c.prompt.trim()) message = "صورت سؤال خالی است.";
    else if (!c.skill.trim()) message = "مهارت مشخص نشده است.";
    else if (row.image && !c.alt.trim()) message = "توضیح تصویر خالی است.";
    else {
      try {
        if (c.points100 < 1) throw Error("بارم نامعتبر است.");
        const draft = fromVersion(c, row.command.key, row.command.structuredKey);
        if (kinds[draft.kind].family === "choice" && draft.options.some((o) => !o.text.trim()))
          throw Error("متن یکی از گزینه‌ها خالی است.");
        encode(draft, c.points100);
      } catch (e) { message = (e as Error).message || "ساختار سؤال ناقص است."; }
    }
    return message ? [{ index, number: row.number, message }] : [];
  });
}
export function WordExchange({
  center,
  canDesign,
}: {
  center: string;
  canDesign: boolean;
}) {
  const root = `/api/centers/${encodeURIComponent(center)}/question-word`,
    [batch, B] = useState<Batch | null>(null),
    [busy, W] = useState(false),
    [message, M] = useState(""),
    [dirty, D] = useState(false),
    [mode, Mode] = useState<"word" | "text">("word"),
    [textDraft, TextDraft] = useState(""),
    [textSource, TextSource] = useState("متن چسبانده‌شده"),
    [bulkSkill, BulkSkill] = useState(""),
    [bulkPoints, BulkPoints] = useState(""),
    [rowEpoch, RowEpoch] = useState(0),
    [ack, A] = useState(false),
    [query, Q] = useState(""),
    [page, P] = useState<S["QuestionPage"] | null>(null),
    [selected, S] = useState<Record<string, S["QuestionItem"]>>({});
  const problems = batch?.state === "draft" ? reviewProblems(batch) : [];
  const missingCourses = batch?.state === "draft"
    ? batch.payload.rows.filter((r) => !r.command.content.courseId).length
    : 0;
  const sharedCourseId = batch?.state === "draft" && missingCourses === 0
    && batch.payload.rows.every((r) => r.command.content.courseId === batch.payload.rows[0].command.content.courseId)
    ? batch.payload.rows[0].command.content.courseId
    : "";
  useUnsavedChanges(dirty || textDraft.trim().length > 0, M);
  function adopt(b: Batch) {
    B(b);
    A(b.payload.acknowledged);
    D(false);
    if (typeof window !== "undefined") {
      const u = new URL(location.href);
      u.searchParams.set("batch", b.id);
      history.replaceState(null, "", u);
    }
  }
  async function run(task: () => Promise<void>) {
    W(true);
    M("");
    try {
      await task();
    } catch (e) {
      M((e as Error).message);
    } finally {
      W(false);
    }
  }
  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await run(async () => {
      const r = await checked(
        await fetch(root + "/batches", { method: "POST", body: form }),
      );
      adopt(await r.json());
      M("فایل برای بازبینی آماده شد؛ هنوز سؤالی در بانک ثبت نشده است.");
    });
  }
  async function pickTextFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      M("فایل TXT باید حداکثر ۲ مگابایت باشد.");
      return;
    }
    try {
      const value = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      TextDraft(value);
      TextSource(file.name);
      M("متن فایل بارگذاری شد؛ پیش از استخراج می‌توانید آن را بررسی کنید.");
    } catch { M("فایل باید با کدگذاری UTF-8 ذخیره شده باشد."); }
  }
  async function stageText(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await run(async () => {
      const r = await checked(await fetch(root + "/text-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: textDraft, source: textSource }),
      }));
      adopt(await r.json());
      TextDraft("");
      M("متن برای بازبینی آماده شد؛ هنوز سؤالی در بانک ثبت نشده است.");
    });
  }
  function applyShared() {
    if (!batch) return;
    let points100: number | undefined;
    try { if (bulkPoints.trim()) points100 = cents(bulkPoints); }
    catch (e) { M((e as Error).message); return; }
    if (bulkSkill.trim().length > 300) { M("مهارت باید حداکثر ۳۰۰ نویسه باشد."); return; }
    if (points100 === undefined && !bulkSkill.trim()) { M("بارم یا مهارت مشترک را وارد کنید."); return; }
    B({ ...batch, payload: { ...batch.payload, rows: batch.payload.rows.map((r) => {
      const c = r.command;
      const content = { ...c.content, ...(points100 === undefined ? {} : { points100 }), ...(bulkSkill.trim() ? { skill: bulkSkill.trim() } : {}) };
      return { ...r, command: { ...c, content } };
    }) } });
    RowEpoch((n) => n + 1);
    D(true);
    A(false);
    M("مشخصات مشترک اعمال شد؛ هر سؤال و جمع بارم اجزای آن را بازبینی کنید.");
  }
  async function restore() {
    await run(async () => {
      const id = new URL(location.href).searchParams.get("batch");
      if (!id) throw Error("دسته‌ای برای بازخوانی در نشانی صفحه وجود ندارد.");
      adopt(
        await (
          await checked(
            await fetch(root + "/batches/" + encodeURIComponent(id)),
          )
        ).json(),
      );
    });
  }
  async function save() {
    if (!batch) return;
    await run(async () => {
      adopt(
        await (
          await checked(
            await fetch(root + "/batches/" + batch.id, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                expectedRevision: batch.revision,
                rows: batch.payload.rows.map((r) => r.command),
                acknowledged: ack,
              }),
            }),
          )
        ).json(),
      );
      M("اصلاحات ذخیره شد؛ برای افزودن به بانک، ثبت نهایی را بزنید.");
    });
  }
  async function confirm() {
    if (!batch) return;
    await run(async () => {
      adopt(
        await (
          await checked(
            await fetch(root + "/batches/" + batch.id + "/confirm", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ expectedRevision: batch.revision }),
            }),
          )
        ).json(),
      );
      M("همهٔ سؤال‌ها در بانک ثبت شدند.");
    });
  }
  async function cancel() {
    if (!batch) return;
    await run(async () => {
      await checked(
        await fetch(root + "/batches/" + batch.id, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedRevision: batch.revision }),
        }),
      );
      B(null);
      D(false);
      A(false);
      history.replaceState(null, "", location.pathname);
      M("دسته کنار گذاشته شد.");
    });
  }
  async function search(n = 1) {
    await run(async () => {
      P(
        await (
          await checked(
            await fetch(
              `/api/centers/${encodeURIComponent(center)}/questions?` +
                new URLSearchParams({ q: query, page: String(n) }),
            ),
          )
        ).json(),
      );
    });
  }
  return (
    <div className="stack question-word">
      <p role="status" aria-live="polite">
        {message}
      </p>
      {canDesign && (
        <section className="stack">
          <h2>ورود سؤال از Word یا متن</h2>
          <ol className="qw-steps">
            <li><strong>۱. قالب را بگیرید</strong><span>قالب سادهٔ تست و تشریحی با مثال آماده است؛ جدول ندارد.</span></li>
            <li><strong>۲. سؤال‌ها را بنویسید</strong><span>پاسخ، سطح، بارم، درس، مبحث و منبع را همان‌جا بنویسید؛ سامانه خودش تشخیص می‌دهد.</span></li>
            <li><strong>۳. بارگذاری و بازبینی</strong><span>پیش‌نمایش هر سؤال و خطاهایش را نشان می‌دهد؛ بدون تأیید شما چیزی ثبت نمی‌شود.</span></li>
          </ol>
          <div className="qw-format">
            <div>
              <h3>شکل هر سؤال تستی</h3>
              <pre>{`سؤال ۱ | تستی
بارم: ۱ | سطح: متوسط | درس: ریاضی | مبحث: معادله | منبع: کتاب ص ۴۲
صورت سؤال؟
الف) گزینهٔ اول
ب) گزینهٔ دوم
ج) گزینهٔ سوم
د) گزینهٔ چهارم
پاسخ: ب
توضیح پاسخ: …`}</pre>
            </div>
            <div>
              <h3>شکل هر سؤال تشریحی</h3>
              <pre>{`سؤال ۲ | تشریحی
بارم: ۲ | سطح: دشوار | درس: ادبیات | منبع: امتحان نهایی
صورت سؤال…
پاسخ نمونه: …
معیارها: درستی محتوا=۱؛ استدلال=۱`}</pre>
            </div>
          </div>
          {!batch && (
            <>
            <div className="question-actions" role="group" aria-label="روش ورود سؤال">
              <button type="button" aria-pressed={mode === "word"} onClick={() => Mode("word")}>فایل Word</button>
              <button type="button" aria-pressed={mode === "text"} onClick={() => Mode("text")}>متن یا TXT</button>
            </div>
            {mode === "text" ? <form className="stack question-text-import" onSubmit={stageText}>
              <p>همان قالب بالا را اینجا بچسبانید یا فایل TXT بدهید. سقف ۱۰۰ سؤال و ۲ مگابایت است.</p>
              <label>فایل متنی UTF-8<input type="file" accept=".txt,text/plain" onChange={pickTextFile} /></label>
              <label>متن سؤال‌ها<textarea required rows={12} value={textDraft} onChange={(e) => { TextDraft(e.target.value); TextSource("متن چسبانده‌شده"); }} placeholder={"سؤال ۱ | تستی\nبارم: ۱ | سطح: متوسط | درس: ریاضی | منبع: کتاب\nصورت سؤال؟\nالف) …\nب) …\nج) …\nد) …\nپاسخ: ب"} /></label>
              <button disabled={busy || !textDraft.trim()}>استخراج برای بازبینی</button>
            </form> : <>
            <a className="button qw-download" href={root + "/template"}>دریافت قالب سؤال‌های Word</a>
            <form className="stack" onSubmit={upload}>
              <label>
                فایل پرشدهٔ قالب (.docx)
                <input type="file" name="file" accept=".docx,.doc" required />
              </label>
              <button disabled={busy}>بارگذاری و پیش‌نمایش</button>
            </form></>}
            </>
          )}
          <button type="button" disabled={busy || dirty} onClick={restore}>
            بازخوانی دسته از نشانی صفحه
          </button>
          {batch && batch.state === "draft" && (
            <div className="stack">
              <h3>بازبینی {batch.source}</h3>
              <p>تعداد استخراج‌شده: {batch.payload.rows.length.toLocaleString("fa")} سؤال · {batch.payload.rows.filter((r) => r.issues?.length).length.toLocaleString("fa")} سؤال دارای نکتهٔ بازبینی · {(batch.payload.warnings?.length || 0).toLocaleString("fa")} هشدار عمومی</p>
              {problems.length > 0 && <aside aria-label="سؤال‌های ناقص"><strong>{problems.length.toLocaleString("fa")} سؤال برای ثبت نهایی ناقص است</strong><ul>{problems.slice(0, 10).map((p) => <li key={p.index}><button type="button" onClick={() => { const el = document.getElementById(`question-import-row-${p.index}`) as HTMLDetailsElement | null; if (el) { el.open = true; el.scrollIntoView({ block: "center" }); } }}>سؤال {p.number.toLocaleString("fa")}: {p.message}</button></li>)}</ul>{problems.length > 10 && <p>ابتدا این موارد را اصلاح کنید؛ سپس موارد بعدی نمایش داده می‌شوند.</p>}</aside>}
              <p>
                صورت، نوع، بارم، کلید و مرجع هر سؤال را با فایل اصلی مقایسه
                کنید. ثبت نهایی همهٔ سؤال‌ها با هم انجام می‌شود.
              </p>
              {batch.payload.warnings?.length > 0 && (
                <aside aria-label="هشدارهای استخراج">
                  <ul>
                    {batch.payload.warnings.map((v, i) => (
                      <li key={i}>{v.message}</li>
                    ))}
                  </ul>
                </aside>
              )}
              <CatalogPicker
                center={center}
                kind="course"
                label="درس مشترک سؤال‌های این دسته"
                value={sharedCourseId}
                disabled={busy}
                onChange={(entry) => {
                  B({
                    ...batch,
                    payload: {
                      ...batch.payload,
                      rows: batch.payload.rows.map((r) => ({
                        ...r,
                        command: {
                          ...r.command,
                          content: {
                            ...r.command.content,
                            courseId: entry.id,
                            topicId: "",
                          },
                        },
                      })),
                    },
                  });
                  D(true);
                  A(false);
                }}
              />
              {missingCourses > 0 && <p role="alert">برای ثبت نهایی، درس مشترک این دسته را انتخاب کنید. این مورد مربوط به کل دسته است و نقص صورت یا کلید سؤال‌ها محسوب نمی‌شود.</p>}
              <div className="question-text-shared">
                <label>مهارت مشترک<input value={bulkSkill} maxLength={300} onChange={(e) => BulkSkill(e.target.value)} placeholder="برای اعمال به همهٔ سؤال‌ها" /></label>
                <label>بارم مشترک<input value={bulkPoints} inputMode="decimal" onChange={(e) => BulkPoints(e.target.value)} placeholder="مثلاً ۱" /></label>
                <button type="button" disabled={busy} onClick={applyShared}>اعمال مشخصات به همه</button>
              </div>
              <fieldset disabled={busy}>
                <legend>اصلاح سؤال‌ها</legend>
                {batch.payload.rows.map((r, i) => (
                  <RowEditor
                    id={`question-import-row-${i}`}
                    key={batch.id + ":" + batch.revision + ":" + rowEpoch + ":" + i}
                    row={r}
                    index={i}
                    change={(cmd) => {
                      B({
                        ...batch,
                        payload: {
                          ...batch.payload,
                          rows: batch.payload.rows.map((v, j) =>
                            j === i ? { ...v, command: cmd } : v,
                          ),
                        },
                      });
                      D(true);
                      A(false);
                    }}
                  />
                ))}
              </fieldset>
              <label className="question-import-confirmation">
                <input
                  type="checkbox"
                  checked={ack}
                  disabled={busy}
                  onChange={(e) => {
                    A(e.target.checked);
                    D(true);
                  }}
                />
                تمام سؤال‌ها، تصاویر و هشدارهای استخراج را با فایل اصلی بررسی
                کردم.
              </label>
              <div className="question-actions">
                <button type="button" disabled={busy || !dirty} onClick={save}>
                  ذخیرهٔ بازبینی
                </button>
                <button
                  type="button"
                  disabled={busy || dirty || !ack || missingCourses > 0 || problems.length > 0}
                  onClick={confirm}
                >
                  ثبت نهایی در بانک سؤال
                </button>
              </div>
              {!busy && (dirty || !ack || missingCourses > 0 || problems.length > 0) && <p role="status">{missingCourses > 0 ? "درس مشترک را انتخاب کنید. " : ""}{problems.length > 0 ? "موارد فهرست سؤال‌های ناقص را اصلاح کنید. " : ""}{dirty ? "تغییرات را با «ذخیرهٔ بازبینی» ثبت کنید. " : ""}{!ack ? "تأیید بازبینی را علامت بزنید و ذخیره کنید." : ""}</p>}
              <details>
                <summary>کنار گذاشتن دسته</summary>
                <p>داده‌های موقت این دسته حذف می‌شوند.</p>
                <button type="button" disabled={busy} onClick={cancel}>
                  کنار گذاشتن دستهٔ ثبت‌نشده
                </button>
              </details>
            </div>
          )}
          {batch?.state === "confirmed" && (
            <section className="stack">
              <h3>
                {batch.questionIds.length.toLocaleString("fa")} سؤال ثبت شد
              </h3>
              <ul>
                {batch.questionIds.map((id, i) => (
                  <li key={id}>
                    <Link href={`/workspace/${center}/questions/${id}`}>
                      مشاهدهٔ سؤال {(i + 1).toLocaleString("fa")}
                    </Link>
                  </li>
                ))}
              </ul>
              <WordDownload
                center={center}
                questions={batch.questionIds.map((id) => ({ id, version: 1 }))}
              />
              <button
                type="button"
                onClick={() => {
                  B(null);
                  history.replaceState(null, "", location.pathname);
                }}
              >
                ورود فایل دیگر
              </button>
            </section>
          )}
        </section>
      )}
      <section className="stack">
        <h2>خروجی سؤال‌های بانک</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <label>
            جست‌وجوی سؤال برای خروجی
            <input value={query} onChange={(e) => Q(e.target.value)} />
          </label>
          <button disabled={busy}>جست‌وجو</button>
        </form>
        {page && (
          <>
            <ul className="question-word-selection">
              {page.items.map((v) => (
                <li key={v.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!selected[v.id]}
                      disabled={
                        busy ||
                        (!selected[v.id] && Object.keys(selected).length >= 100)
                      }
                      onChange={(e) =>
                        S((prev) => {
                          const next = { ...prev };
                          if (e.target.checked) next[v.id] = v;
                          else delete next[v.id];
                          return next;
                        })
                      }
                    />
                    {v.prompt} · نسخهٔ {v.version.toLocaleString("fa")}
                  </label>
                </li>
              ))}
            </ul>
            <div className="question-actions">
              <button
                disabled={busy || page.page <= 1}
                onClick={() => search(page.page - 1)}
              >
                قبلی
              </button>
              <span>صفحهٔ {page.page.toLocaleString("fa")}</span>
              <button
                disabled={busy || page.page * page.pageSize >= page.total}
                onClick={() => search(page.page + 1)}
              >
                بعدی
              </button>
            </div>
          </>
        )}
        <p>
          {Object.keys(selected).length.toLocaleString("fa")} سؤال انتخاب شده
          است.
        </p>
        {Object.keys(selected).length > 0 && (
          <button type="button" onClick={() => S({})}>
            پاک کردن انتخاب‌ها
          </button>
        )}
        <WordDownload
          center={center}
          questions={Object.values(selected).map((v) => ({
            id: v.id,
            version: v.version,
          }))}
        />
      </section>
    </div>
  );
}
