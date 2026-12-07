"use client";
import { normalizeDigits } from "../../lib/locale";
import { useRef, useState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
import { PersianDateTimeField } from "../../components/forms/PersianDateTimeField";
import { QuestionPicker } from "./QuestionPicker";
import { AudiencePicker } from "./AudiencePicker";
import { ExamPreview } from "./Preview";
type M = components["schemas"];
type Panel = "settings" | "questions" | "preview";
const empty: M["ExamContent"] = {
  yearId: "",
  classes: [],
  offerings: [],
  title: "",
  instructions: "",
  opensLocal: "",
  closesLocal: "",
  minutes: 30,
  groups: [],
  users: [],
  questions: [],
};
export function ExamEditor({
  center,
  options,
  initial,
}: {
  center: string;
  options: M["ExamOptions"];
  initial?: M["ExamPreview"];
}) {
  const router = useRouter(),
    [content, C] = useState(initial?.content ?? empty),
    [saved, S] = useState(initial),
    [tab, T] = useState<Panel>(initial ? "preview" : "settings"),
    [message, M] = useState(""),
    [busy, B] = useState(false),
    [stale, X] = useState(false),
    [dirty, D] = useState(false);
  const request = useRef<string | null>(null);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  function edit(patch: Partial<M["ExamContent"]>) {
    C((old) => ({ ...old, ...patch }));
    D(true);
    request.current = null;
    M("");
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      !content.title.trim() ||
      !content.opensLocal ||
      !content.closesLocal ||
      content.closesLocal <= content.opensLocal ||
      !Number.isInteger(content.minutes) ||
      content.minutes < 1
    ) {
      T("settings");
      M("عنوان، مدت و تاریخ‌های معتبر را وارد کنید.");
      return;
    }
    if (
      !content.users.length &&
      !content.groups.length &&
      !content.classes?.length &&
      !content.offerings?.length
    ) {
      T("settings");
      M("حداقل یک کلاس، ارائهٔ درس، هنرجو یا گروه انتخاب کنید.");
      return;
    }
    if (!content.questions.length) {
      T("questions");
      M("حداقل یک سؤال از بانک انتخاب کنید.");
      return;
    }
    B(true);
    M("");
    if (!request.current) request.current = crypto.randomUUID();
    const body: M["ExamCommand"] = {
      requestId: request.current,
      expectedRevision: saved?.revision ?? 0,
      content,
    };
    try {
      const r = await fetch(
        "/api/centers/" +
          encodeURIComponent(center) +
          "/exams" +
          (saved ? "/" + saved.id : ""),
        {
          method: saved ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!r.ok) {
        M((await r.json()).message);
        X(r.status === 409);
        return;
      }
      const result: M["ExamPreview"] = await r.json();
      S(result);
      C(result.content);
      D(false);
      request.current = null;
      T("preview");
      M("پیش‌نویس ذخیره شد.");
      if (!saved)
        router.replace(
          "/workspace/" + encodeURIComponent(center) + "/exams/" + result.id,
        );
      else router.refresh();
    } catch {
      M("تأیید ذخیره دریافت نشد. برای تلاش مجدد همان دکمه را بزنید.");
    } finally {
      B(false);
    }
  }
  function published(result: M["ExamPreview"]) {
    S(result);
    C(result.content);
    D(false);
    router.refresh();
  }
  if (saved?.publishedAt) return <ExamPreview value={saved} center={center} />;
  return (
    <div className="exam-editor">
      <div className="exam-editor-top">
        <p>
          {saved
            ? "پیش‌نویس ذخیره‌شده · نسخهٔ " + saved.revision.toLocaleString("fa")
            : "آزمون جدید"}
          {dirty ? " · تغییرات ذخیره نشده" : ""}
        </p>
        <div className="exam-tabs" role="group" aria-label="مراحل ساخت آزمون">
          {(
            [
              ["settings", "مشخصات و مخاطبان"],
              ["questions", "انتخاب سؤال"],
              ["preview", "پیش‌نمایش انتشار"],
            ] as const
          ).map(([key, title]) => (
            <button
              type="button"
              aria-pressed={tab === key}
              disabled={key === "preview" && (!saved || dirty)}
              onClick={() => T(key)}
              key={key}
            >
              {title}
            </button>
          ))}
        </div>
      </div>
      {tab === "preview" && saved && !dirty ? (
        <ExamPreview value={saved} center={center} onPublished={published} />
      ) : (
        <form onSubmit={save} aria-label="ساخت آزمون">
          <fieldset disabled={busy || stale}>
            {tab === "settings" && (
              <div className="exam-editor-settings">
                <div>
                  <section className="exam-section">
                    <h2>مشخصات آزمون</h2>
                    <label>
                      عنوان آزمون
                      <input
                        required
                        maxLength={500}
                        value={content.title}
                        onChange={(e) => edit({ title: e.target.value })}
                        placeholder="مثلاً مبانی رنگ و ترکیب‌بندی"
                      />
                    </label>
                    <label>
                      راهنمای داوطلب
                      <textarea
                        rows={4}
                        maxLength={12000}
                        value={content.instructions}
                        onChange={(e) => edit({ instructions: e.target.value })}
                      />
                    </label>
                    <div className="exam-time-grid">
                      <PersianDateTimeField
                        label="آغاز دسترسی"
                        value={content.opensLocal}
                        onChange={(opensLocal) => edit({ opensLocal })}
                      />
                      <PersianDateTimeField
                        label="پایان دسترسی"
                        value={content.closesLocal}
                        onChange={(closesLocal) => edit({ closesLocal })}
                      />
                    </div>
                    <div className="exam-duration">
                      <label>
                        مدت آزمون، دقیقه
                        <input
                          inputMode="numeric"
                          min={1}
                          max={1440}
                          required
                          value={content.minutes}
                          onChange={(e) =>
                            edit({
                              minutes: Number(normalizeDigits(e.target.value)),
                            })
                          }
                        />
                      </label>
                      <p>
                        ساعت‌ها بر اساس <bdi>{options.timezone}</bdi> تفسیر
                        می‌شوند. پایان پنجره بر مدت باقی‌مانده اولویت دارد.
                      </p>
                    </div>
                  </section>
                </div>
                <AudiencePicker
                  center={center}
                  content={content}
                  change={edit}
                  disabled={busy || stale}
                />
              </div>
            )}
            {tab === "questions" && (
              <div className="exam-question-stage">
                <QuestionPicker
                  center={center}
                  selected={content.questions}
                  change={(questions) => edit({ questions })}
                  disabled={busy || stale}
                />
                <aside className="exam-order">
                  <h2>ترتیب ارائه</h2>
                  <p>انتخاب‌ها با نسخهٔ مشخص ذخیره می‌شوند.</p>
                  {content.questions.map((q, i) => (
                    <div key={q.id}>
                      <strong>سؤال {(i + 1).toLocaleString("fa")}</strong>
                      <small>نسخهٔ {q.version.toLocaleString("fa")}</small>
                      <div>
                        <button
                          type="button"
                          aria-label={
                            "بالا بردن سؤال " + (i + 1).toLocaleString("fa")
                          }
                          disabled={i === 0}
                          onClick={() => {
                            const next = [...content.questions];
                            [next[i - 1], next[i]] = [next[i], next[i - 1]];
                            edit({ questions: next });
                          }}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={
                            "پایین بردن سؤال " + (i + 1).toLocaleString("fa")
                          }
                          disabled={i === content.questions.length - 1}
                          onClick={() => {
                            const next = [...content.questions];
                            [next[i + 1], next[i]] = [next[i], next[i + 1]];
                            edit({ questions: next });
                          }}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          aria-label={
                            "حذف سؤال " + (i + 1).toLocaleString("fa")
                          }
                          onClick={() =>
                            edit({
                              questions: content.questions.filter(
                                (item) => item.id !== q.id,
                              ),
                            })
                          }
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </aside>
              </div>
            )}
          </fieldset>
          <div className="exam-save-bar">
            <p role="status">
              {message ||
                "پیش از انتشار، پیش‌نویس را ذخیره و نتیجه را بررسی کنید."}
            </p>
            <div>
              {tab === "settings" && (
                <button
                  type="button"
                  className="exam-secondary"
                  onClick={() => T("questions")}
                >
                  ادامه به انتخاب سؤال ←
                </button>
              )}
              <button disabled={busy || stale}>
                {busy ? "در حال ذخیره…" : "ذخیره و پیش‌نمایش"}
              </button>
            </div>
            {stale && (
              <button type="button" onClick={() => location.reload()}>
                بازخوانی آزمون
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
