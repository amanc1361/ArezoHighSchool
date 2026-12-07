"use client";

import { normalizeDigits as latin } from "../../lib/locale";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
import { CatalogPicker } from "../education/CatalogPicker";
import { QuestionPreview } from "./Preview";
type Content = components["schemas"]["QuestionContent"];
type Version = components["schemas"]["QuestionVersion"];
const empty: Content = {
  prompt: "",
  choices: ["", "", "", ""],
  imageId: "",
  alt: "",
  courseId: "",
  topicId: "",
  subject: "",
  topic: "",
  skill: "",
  source: "",
  difficulty: "medium",
  points100: 100,
  fixedOptions: false,
};
export function QuestionEditor({
  center,
  initial,
}: {
  center: string;
  initial?: Version;
}) {
  const router = useRouter(),
    [content, setContent] = useState<Content>(initial?.content ?? empty),
    [key, setAnswerKey] = useState(initial?.key ?? 0),
    [points, setPoints] = useState(
      String((initial?.content.points100 ?? 100) / 100),
    ),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [stale, setStale] = useState(false),
    [dirty, setDirty] = useState(false),
    [mobile, setMobilePreview] = useState(true),
    [version, setVersion] = useState(initial),
    [previewTab, setPreviewTab] = useState(false);
  const request = useRef<string | null>(null);
  const root = "/api/centers/" + encodeURIComponent(center) + "/questions";
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function edit(patch: Partial<Content>) {
    setContent((c) => ({ ...c, ...patch }));
    request.current = null;
    setDirty(true);
    setMessage("");
  }
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setMessage("تصویر باید حداکثر ۳ مگابایت باشد.");
      return;
    }
    setBusy(true);
    const body = new FormData();
    body.set("image", file);
    try {
      const r = await fetch(root + "/images", { method: "POST", body });
      if (!r.ok) {
        setMessage((await r.json()).message);
        return;
      }
      const result: components["schemas"]["QuestionImage"] = await r.json();
      edit({ imageId: result.id });
    } catch {
      setMessage("تصویر ارسال نشد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!content.courseId) {
      setMessage("درس را از فهرست تعاریف آموزشی انتخاب کنید.");
      return;
    }
    const n = Number(latin(points));
    if (
      !Number.isFinite(n) ||
      n <= 0 ||
      Math.abs(Math.round(n * 100) - n * 100) > 0.000001
    ) {
      setMessage("بارم را با حداکثر دو رقم اعشار وارد کنید.");
      return;
    }
    if (!request.current) request.current = crypto.randomUUID();
    const command: components["schemas"]["QuestionCommand"] = {
      content: { ...content, points100: Math.round(n * 100) },
      key,
      expectedVersion: version?.version ?? 0,
      requestId: request.current,
    };
    setBusy(true);
    try {
      const r = await fetch(root + (version ? "/" + version.id : ""), {
        method: version ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      });
      if (!r.ok) {
        setMessage((await r.json()).message);
        setStale(r.status === 409);
        return;
      }
      const saved: Version = await r.json();
      setVersion(saved);
      setContent(saved.content);
      setDirty(false);
      request.current = null;
      setMessage(
        "نسخهٔ " + saved.version.toLocaleString("fa") + " در سرور ذخیره شد.",
      );
      if (!version) {
        router.replace(
          "/workspace/" + encodeURIComponent(center) + "/questions/" + saved.id,
        );
      } else {
        router.refresh();
      }
    } catch {
      setMessage("تأیید ذخیره دریافت نشد. برای تلاش مجدد همان دکمه را بزنید.");
    } finally {
      setBusy(false);
    }
  }
  const readOnly = initial && !initial.canEdit;
  return (
    <div className="question-studio">
      <div className="question-studio-toolbar">
        <p>
          {version
            ? "نسخهٔ " +
              version.version.toLocaleString("fa") +
              " · " +
              version.author
            : "پیش‌نویس سؤال جدید"}
          {dirty ? " · تغییرات ذخیره نشده" : ""}
        </p>
        <div className="question-preview-switch">
          <button
            type="button"
            aria-pressed={!previewTab}
            onClick={() => setPreviewTab(false)}
          >
            ویرایش سؤال
          </button>
          <button
            type="button"
            aria-pressed={previewTab}
            onClick={() => setPreviewTab(true)}
          >
            پیش‌نمایش
          </button>
        </div>
      </div>
      <div className="question-studio-grid">
        <form
          onSubmit={save}
          className={
            "question-edit " + (previewTab ? "studio-hidden-mobile" : "")
          }
          aria-label="تألیف سؤال"
        >
          <fieldset disabled={busy || stale || !!readOnly}>
            <section className="question-section">
              <div className="question-section-heading">
                <h2>صورت سؤال</h2>
                <span>تک‌گزینه‌ای</span>
              </div>
              <label>
                متن سؤال
                <textarea
                  name="prompt"
                  aria-label="متن سؤال"
                  required
                  rows={4}
                  maxLength={20000}
                  value={content.prompt}
                  onChange={(e) => edit({ prompt: e.target.value })}
                  placeholder="سؤال را با توجه به تصویر یا مبحث موردنظر بنویسید."
                />
              </label>
              <div className="question-upload">
                {content.imageId ? (
                  <>
                    <img
                      src={root + "/images/" + content.imageId}
                      alt={content.alt}
                    />
                    <button
                      type="button"
                      className="secondary-action"
                      onClick={() => edit({ imageId: "", alt: "" })}
                    >
                      برداشتن تصویر از سؤال
                    </button>
                  </>
                ) : (
                  <p>تصویر مرجع را انتخاب کنید.</p>
                )}
                <label className="question-file-picker">
                  تصویر اثر هنری
                  <input
                    type="file"
                    aria-label="تصویر اثر هنری"
                    accept="image/png,image/jpeg"
                    onChange={(e) => upload(e.target.files?.[0])}
                  />
                </label>
                <small>PNG یا JPEG · حداکثر ۳ مگابایت</small>
              </div>
              {content.imageId && (
                <label>
                  توضیح تصویر
                  <input
                    required
                    maxLength={2000}
                    value={content.alt}
                    onChange={(e) => edit({ alt: e.target.value })}
                    placeholder="ویژگی‌های قابل مشاهدهٔ اثر را توضیح دهید."
                  />
                </label>
              )}
            </section>
            <section className="question-section">
              <div className="question-section-heading">
                <h2>گزینه‌ها و کلید</h2>
                <span>{content.choices.length.toLocaleString("fa")} گزینه</span>
              </div>
              <p className="question-help">
                دایرهٔ کنار پاسخ صحیح را انتخاب کنید.
              </p>
              {content.choices.map((choice, i) => (
                <div
                  className={"question-choice " + (key === i ? "correct" : "")}
                  key={i}
                >
                  <label className="question-key" title="پاسخ صحیح">
                    <input
                      type="radio"
                      name="key"
                      checked={key === i}
                      onChange={() => {
                        setAnswerKey(i);
                        request.current = null;
                        setDirty(true);
                      }}
                      aria-label={"گزینهٔ صحیح " + (i + 1).toLocaleString("fa")}
                    />
                    <span>{(i + 1).toLocaleString("fa")}</span>
                  </label>
                  <input
                    required
                    aria-label={"متن گزینهٔ " + (i + 1).toLocaleString("fa")}
                    value={choice}
                    maxLength={4000}
                    onChange={(e) =>
                      edit({
                        choices: content.choices.map((v, j) =>
                          j === i ? e.target.value : v,
                        ),
                      })
                    }
                  />
                  {content.choices.length > 2 && (
                    <button
                      type="button"
                      aria-label={"حذف گزینهٔ " + (i + 1).toLocaleString("fa")}
                      onClick={() => {
                        edit({
                          choices: content.choices.filter((_, j) => j !== i),
                        });
                        if (key === i) setAnswerKey(0);
                        else if (key > i) setAnswerKey(key - 1);
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {content.choices.length < 8 && (
                <button
                  type="button"
                  className="question-text-button"
                  onClick={() => edit({ choices: [...content.choices, ""] })}
                >
                  + افزودن گزینه
                </button>
              )}
              <label className="question-checkbox">
                <input
                  type="checkbox"
                  checked={content.fixedOptions}
                  onChange={(e) => edit({ fixedOptions: e.target.checked })}
                />
                ترتیب گزینه‌ها ثابت بماند
              </label>
            </section>
            <section className="question-section">
              <h2>مشخصات آموزشی</h2>
              <div className="question-metadata">
                <CatalogPicker
                  center={center}
                  kind="course"
                  label="درس"
                  value={content.courseId}
                  onChange={(entry) =>
                    edit({
                      courseId: entry.id,
                      subject: entry.title,
                      topicId: "",
                      topic: "",
                    })
                  }
                />
                {!content.courseId && (
                  <p className="question-help">
                    درس باید از تعاریف آموزشی مرکز انتخاب شود.
                    {initial?.content.subject
                      ? " عنوان قبلی: " + initial.content.subject
                      : ""}
                  </p>
                )}
                <label>
                  مهارت
                  <input
                    required
                    maxLength={300}
                    value={content.skill}
                    onChange={(e) => edit({ skill: e.target.value })}
                  />
                </label>
                <label>
                  دشواری تخمینی
                  <select
                    value={content.difficulty}
                    onChange={(e) =>
                      edit({
                        difficulty: e.target.value as Content["difficulty"],
                      })
                    }
                  >
                    <option value="easy">آسان</option>
                    <option value="medium">متوسط</option>
                    <option value="hard">دشوار</option>
                  </select>
                </label>
                <label>
                  بارم
                  <input
                    inputMode="decimal"
                    value={points}
                    required
                    onChange={(e) => {
                      setPoints(e.target.value);
                      request.current = null;
                      setDirty(true);
                    }}
                  />
                </label>
                <label>
                  منبع
                  <input
                    maxLength={2000}
                    value={content.source}
                    onChange={(e) => edit({ source: e.target.value })}
                  />
                </label>
              </div>
            </section>
          </fieldset>
          <div className="question-save">
            <p role="status">
              {message || "ثبت هر ویرایش، نسخهٔ تازه‌ای از سؤال می‌سازد."}
            </p>
            {!readOnly && (
              <button disabled={busy || stale}>
                {busy ? "در حال ذخیره…" : "ذخیرهٔ نسخه"}
              </button>
            )}
            {stale && (
              <button type="button" onClick={() => location.reload()}>
                بازخوانی نسخهٔ جدید
              </button>
            )}
          </div>
        </form>
        <aside
          className={
            "question-preview-pane " +
            (!previewTab ? "studio-hidden-mobile" : "")
          }
        >
          <div className="question-preview-controls">
            <strong>نمایش سؤال</strong>
            <div>
              <button
                type="button"
                aria-pressed={mobile}
                onClick={() => setMobilePreview(true)}
              >
                موبایل
              </button>
              <button
                type="button"
                aria-pressed={!mobile}
                onClick={() => setMobilePreview(false)}
              >
                کامل
              </button>
            </div>
          </div>
          <QuestionPreview
            content={{
              ...content,
              points100: Number(latin(points)) * 100 || 0,
            }}
            center={center}
            mobile={mobile}
          />
        </aside>
      </div>
    </div>
  );
}
