"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useCommand } from "../classroom/useCommand";
import { CommandStatus } from "../classroom/CommandStatus";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
import { CatalogPicker } from "../education/CatalogPicker";
import { ReferencePicker } from "./ReferencePicker";
import { QuestionSharing } from "./Sharing";
import { QuestionPreview } from "./Preview";
import { FormatFields } from "./formats/Fields";
import {
  kinds,
  defaults,
  fromVersion,
  encode,
  previewBody,
  cents,
  type Kind,
  type Draft,
} from "./formats";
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
    [format, setFormat] = useState<Draft>(() =>
      initial
        ? fromVersion(initial.content, initial.key, initial.structuredKey)
        : defaults("single_choice"),
    ),
    [points, setPoints] = useState(
      String((initial?.content.points100 ?? 100) / 100),
    ),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [stale, setStale] = useState(false),
    [dirty, setDirty] = useState(false),
    [mobile, setMobilePreview] = useState(true),
    [version, setVersion] = useState(initial),
    [sharingPending, setSharingPending] = useState(false),
    [previewTab, setPreviewTab] = useState(false);
  const command = useCommand();
  const drafts = useRef<Partial<Record<Kind, Draft>>>({});
  const attachmentRef = useRef<HTMLDetailsElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  function fail(text: string) {
    setMessage(text);
    requestAnimationFrame(() => messageRef.current?.focus());
  }
  function editFormat(patch: Partial<Draft>) {
    setFormat((d) => ({ ...d, ...patch }));
    setDirty(true);
    setMessage("");
  }
  function selectKind(kind: Kind) {
    drafts.current[format.kind] = format;
    let total = 100;
    try {
      total = cents(points);
    } catch {
      /* Keep unfinished total unchanged. */
    }
    setFormat(drafts.current[kind] || defaults(kind, total));
    setDirty(true);
    setMessage("");
  }
  const root = "/api/centers/" + encodeURIComponent(center) + "/questions";
  useUnsavedChanges(dirty || command.uncertain || busy || command.busy, fail);
  useEffect(() => { if (command.status === 409) setStale(true); }, [command.status]);
  function edit(patch: Partial<Content>) {
    setContent((c) => ({ ...c, ...patch }));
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
      if (attachmentRef.current) attachmentRef.current.open = true;
      edit({ imageId: result.id });
    } catch {
      setMessage("تصویر ارسال نشد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || command.busy || command.uncertain || stale || sharingPending) return;
    if (!content.courseId) {
      fail("درس را از فهرست تعاریف آموزشی انتخاب کنید.");
      return;
    }
    let total: number;
    let payload: ReturnType<typeof encode>;
    try {
      total = cents(points);
      payload = encode(format, total);
    } catch (e) {
      fail(e instanceof Error ? e.message : "ساختار سؤال را بررسی کنید.");
      return;
    }
    const payloadCommand: components["schemas"]["QuestionCommand"] = {
      content: {
        ...content,
        kind: format.kind,
        formatVersion: 1,
        body: payload.body,
        choices: [],
        points100: total,
      },
      structuredKey: payload.key,
      expectedVersion: version?.version ?? 0,
      requestId: crypto.randomUUID(),
    };
    const saved=await command.send<Version>(root+(version?"/"+version.id:""),payloadCommand,version?"PUT":"POST");
    if(saved)accepted(saved);
  }
  function accepted(saved:Version){
    const isNew=!version;
    drafts.current={};
    setVersion(saved);setContent(saved.content);
    setFormat(fromVersion(saved.content,saved.key,saved.structuredKey));
    setPoints(String(saved.content.points100/100));setDirty(false);
    setMessage("نسخهٔ "+saved.version.toLocaleString("fa")+" در سرور ذخیره شد.");
    if(isNew)router.replace("/workspace/"+encodeURIComponent(center)+"/questions/"+saved.id);
    else router.refresh();
  }
  function discard(){
    if(!window.confirm("تغییرات ذخیره‌نشده کنار گذاشته شوند؟"))return;
    drafts.current={};
    setContent(version?.content??empty);
    setFormat(version?fromVersion(version.content,version.key,version.structuredKey):defaults("single_choice"));
    setPoints(String((version?.content.points100??100)/100));setDirty(false);setMessage("");
  }
  const readOnly = initial && !initial.canEdit;
  let previewPoints = 0;
  try {
    previewPoints = cents(points);
  } catch {
    /* Incomplete input is not a grade. */
  }
  return (
    <>
    {version?.canEdit && <QuestionSharing center={center} value={version} disabled={busy||command.busy||command.uncertain||stale||dirty} onChange={setVersion} onPendingChange={setSharingPending} />}
    <div className="question-studio question-composer">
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
          action={root}
          method="post"
          className={
            "question-edit " + (previewTab ? "studio-hidden-mobile" : "")
          }
          aria-label="تألیف سؤال"
        >
          <fieldset disabled={busy || command.busy || command.uncertain || stale || sharingPending || !!readOnly}>
            <legend className="ui-visually-hidden">
              صورت، پاسخ و مشخصات سؤال
            </legend>
            <section className="question-section">
              <div className="question-compose-top">
              <label>
                نوع سؤال
                <select
                  aria-label="نوع سؤال"
                  name="kind"
                  value={format.kind}
                  onChange={(e) => selectKind(e.target.value as Kind)}
                >
                  {Object.entries(kinds).map(([kind, entry]) => (
                    <option key={kind} value={kind}>
                      {entry.label}
                    </option>
                  ))}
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
                      setDirty(true);
                    }}
                  />
                </label>
              </div>
              <label>
                متن سؤال
                <textarea
                  name="prompt"
                  aria-label="متن سؤال"
                  required
                  rows={3}
                  maxLength={20000}
                  value={content.prompt}
                  onChange={(e) => edit({ prompt: e.target.value })}
                  placeholder="صورت سؤال را وارد کنید…"
                />
              </label>
              <details className="question-extras" ref={attachmentRef}
                onInvalidCapture={() => { if (attachmentRef.current) attachmentRef.current.open = true; }}>
                <summary>تصویر و مرجع سؤال{content.imageId || content.reference ? " · پیوست دارد" : ""}</summary>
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
                  ) : null}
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
              <ReferencePicker
                center={center}
                value={content.reference}
                onChange={(reference) => edit({ reference })}
              />
              </details>
            </section>
            <section className="question-section question-answer-section">
              <FormatFields value={format} onChange={editFormat} />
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
              </div>
              <details className="question-extras">
                <summary>دشواری و منبع</summary>
                <div className="question-metadata">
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
                  منبع
                  <input
                    maxLength={2000}
                    value={content.source}
                    onChange={(e) => edit({ source: e.target.value })}
                  />
                </label>
                </div>
              </details>
            </section>
          </fieldset>
          <div className="question-save">
            <CommandStatus {...command} onRetry={async()=>{const saved=await command.retry<Version>();if(saved)accepted(saved)}}/>
            {dirty&&<button type="button" className="secondary-action" aria-label="کنارگذاشتن تغییرات محلی" disabled={busy||command.busy||command.uncertain||sharingPending} onClick={discard}>بازگردانی</button>}
            <p role="status" ref={messageRef} tabIndex={-1}>
              {message}
            </p>
            {!readOnly && (
              <button type="submit" disabled={busy || command.busy || command.uncertain || stale || sharingPending}>
                {busy || command.busy ? "در حال ذخیره…" : "ذخیرهٔ نسخه"}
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
              points100: previewPoints,
              kind: format.kind,
              body: previewBody(format),
            }}
            center={center}
            mobile={mobile}
          />
        </aside>
      </div>
    </div>
    </>
  );
}
