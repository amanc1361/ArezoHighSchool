"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import type { components } from "../identity/schema";
import { CatalogPicker } from "../education/CatalogPicker";
import { FormatFields } from "./formats/Fields";
import {
  fromVersion,
  encode,
  kinds,
  defaults,
  cents,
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
  row,
  index,
  change,
}: {
  row: S["QuestionWordRow"];
  index: number;
  change: (c: Command) => void;
}) {
  const c = row.command,
    [draft, D] = useState<Draft>(() =>
      fromVersion(c.content, c.key, c.structuredKey),
    ),
    [points, P] = useState(String(c.content.points100 / 100));
  function format(d: Draft, p = points) {
    D(d);
    const total = cents(p);
    try {
      const v = encode(d, total);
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
    } catch {
      change({
        ...c,
        content: {
          ...c.content,
          kind: d.kind,
          points100: total,
          body: undefined,
        },
        structuredKey: undefined,
      });
    }
  }
  const image = (s: string) =>
    `data:image/${s.startsWith("/9j") ? "jpeg" : "png"};base64,${s}`;
  return (
    <details className="question-word-row" open={index === 0}>
      <summary>
        سؤال {(index + 1).toLocaleString("fa")} —{" "}
        {c.content.prompt.slice(0, 80)}
      </summary>
      <div className="stack">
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
      </div>
    </details>
  );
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
    [ack, A] = useState(false),
    [course, C] = useState(""),
    [query, Q] = useState(""),
    [page, P] = useState<S["QuestionPage"] | null>(null),
    [selected, S] = useState<Record<string, S["QuestionItem"]>>({});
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
          <h2>ورود از Word</h2>
          <p>
            قالب ده نوع سؤال را دریافت و خانه‌های جدول را ویرایش کنید. فایل آزاد
            فقط به‌صورت متن اولیه استخراج می‌شود و به تکمیل دستی نیاز دارد.
            حداکثر ۸ مگابایت و ۱۰۰ سؤال؛ مهلت بازبینی ۲۴ ساعت است.
          </p>
          <a href={root + "/template"}>دریافت قالب نمونهٔ Word</a>
          {!batch && (
            <form className="stack" onSubmit={upload}>
              <label>
                فایل سؤال‌ها
                <input type="file" name="file" accept=".docx,.doc" required />
              </label>
              <button disabled={busy}>بارگذاری برای بازبینی</button>
            </form>
          )}
          <button type="button" disabled={busy || dirty} onClick={restore}>
            بازخوانی دسته از نشانی صفحه
          </button>
          {batch && batch.state === "draft" && (
            <div className="stack">
              <h3>بازبینی {batch.source}</h3>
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
                value={course}
                disabled={busy}
                onChange={(entry) => {
                  C(entry.id);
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
              <fieldset disabled={busy}>
                <legend>اصلاح سؤال‌ها</legend>
                {batch.payload.rows.map((r, i) => (
                  <RowEditor
                    key={batch.id + ":" + batch.revision + ":" + i}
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
              <label>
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
                  disabled={busy || dirty || !ack}
                  onClick={confirm}
                >
                  ثبت نهایی در بانک سؤال
                </button>
              </div>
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
