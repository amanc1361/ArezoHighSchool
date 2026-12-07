"use client";
import { DialogPortal } from "../../components/overlays/DialogPortal";
import { useState, useRef } from "react";
import Link from "next/link";
import type { components } from "../identity/schema";
import { AudienceRoster } from "./AudienceRoster";
import { QuestionPreview } from "../questions/Preview";
type Preview = components["schemas"]["ExamPreview"];
export function ExamPreview({
  value,
  center,
  onPublished,
}: {
  value: Preview;
  center: string;
  onPublished?: (value: Preview) => void;
}) {
  const [selected, S] = useState(0),
    [busy, B] = useState(false),
    [message, M] = useState(""),
    [confirmed, C] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    q = value.questions[selected];
  const root =
    "/api/centers/" + encodeURIComponent(center) + "/exams/" + value.id;
  async function publish() {
    B(true);
    M("");
    try {
      const r = await fetch(root + "/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: value.revision }),
      });
      if (!r.ok) {
        M((await r.json()).message);
        return;
      }
      const result: Preview = await r.json();
      onPublished?.(result);
      dialog.current?.close();
      M("آزمون منتشر شد.");
    } catch {
      M("نتیجهٔ انتشار دریافت نشد. صفحه را بازخوانی کنید.");
    } finally {
      B(false);
    }
  }
  const format = (s: string) =>
    new Date(s).toLocaleString("fa-IR", {
      timeZone: value.timezone,
      dateStyle: "medium",
      timeStyle: "short",
    });
  return (
    <div className="exam-preview">
      <div className="exam-preview-header">
        <div>
          <span className="exam-status">
            {value.publishedAt ? "منتشرشده" : "پیش‌نویس"}
          </span>
          <h2>{value.content.title}</h2>
          <p>
            {value.author} · نسخهٔ {value.revision.toLocaleString("fa")}
          </p>
        </div>
        {value.canPublish && (
          <button
            type="button"
            disabled={value.audience === 0}
            onClick={() => {
              C(false);
              dialog.current?.showModal();
            }}
          >
            انتشار آزمون
          </button>
        )}
      </div>
      <div className="exam-metrics">
        {[
          [value.questions.length.toLocaleString("fa"), "سؤال"],
          [(value.points100 / 100).toLocaleString("fa"), "مجموع بارم"],
          [value.images.toLocaleString("fa"), "سؤال تصویری"],
          [value.content.minutes.toLocaleString("fa"), "دقیقه"],
        ].map(([number, title]) => (
          <div key={title}>
            <strong>{number}</strong>
            <span>{title}</span>
          </div>
        ))}
      </div>
      <div className="exam-schedule-summary">
        <div>
          <small>آغاز دسترسی</small>
          <strong>{format(value.opensAt)}</strong>
        </div>
        <div>
          <small>پایان دسترسی</small>
          <strong>{format(value.closesAt)}</strong>
        </div>
        <div>
          <small>منطقهٔ زمانی مرکز</small>
          <bdi>{value.timezone}</bdi>
        </div>
        <div>
          <small>داوطلبان مجاز فعلی</small>
          <strong>{value.audience.toLocaleString("fa")} نفر</strong>
        </div>
      </div>
      <details className="exam-audience-review">
        <summary>بازبینی فهرست مخاطبان آزمون</summary>
        <AudienceRoster
          center={center}
          content={value.content}
          examId={value.id}
        />
      </details>
      <p className="exam-policy">
        پایان پاسخ‌گویی هر فرد، زودترِ «شروع + مدت» و «پایان پنجرهٔ دسترسی» خواهد
        بود.
      </p>
      <p className="exam-policy">
        سیاست نمره‌دهی نسخهٔ {value.scoring.version.toLocaleString("fa")} · پاسخ
        درست برابر بارم سؤال، غلط{" "}
        {(value.scoring.wrong100 / 100).toLocaleString("fa")} و سفید{" "}
        {(value.scoring.blank100 / 100).toLocaleString("fa")} نمره. بارم‌ها با
        دقت صدم نمره ثبت می‌شوند.
      </p>
      {value.warnings.map((w) => (
        <p className="exam-warning" key={w}>
          {w}
        </p>
      ))}
      {value.content.instructions && (
        <section className="exam-instructions">
          <h3>راهنمای داوطلب</h3>
          <p>{value.content.instructions}</p>
        </section>
      )}
      <div className="exam-review-grid">
        <nav aria-label="سؤال‌های انتخاب‌شده">
          {value.questions.map((question, i) => (
            <button
              type="button"
              key={question.id}
              aria-pressed={i === selected}
              onClick={() => S(i)}
            >
              <span>{(i + 1).toLocaleString("fa")}</span>
              <div>
                <strong>{question.prompt.slice(0, 100)}</strong>
                <small>
                  نسخهٔ {question.version.toLocaleString("fa")} ·{" "}
                  {(question.points100 / 100).toLocaleString("fa")} نمره
                </small>
              </div>
            </button>
          ))}
        </nav>
        {q && (
          <QuestionPreview
            content={q}
            center={center}
            imageBase={root + "/images/"}
          />
        )}
      </div>
      {value.publishedAt && (
        <p className="exam-policy">
          نسخهٔ منتشرشده ثبت شده است. تغییر بانک سؤال، صورت و کلید این آزمون را
          تغییر نمی‌دهد.
        </p>
      )}
      <p role="status">{message}</p>
      <DialogPortal>
        <dialog ref={dialog} className="exam-publish-dialog">
          <div className="exam-section-heading">
            <h2>انتشار {value.content.title}</h2>
            <button
              type="button"
              className="exam-secondary"
              onClick={() => dialog.current?.close()}
            >
              بستن
            </button>
          </div>
          <p>
            {value.questions.length.toLocaleString("fa")} سؤال با بارم{" "}
            {(value.points100 / 100).toLocaleString("fa")} برای{" "}
            {value.audience.toLocaleString("fa")} داوطلب مجاز در دسترس قرار
            می‌گیرد.
          </p>
          <p>پس از انتشار، ویرایش این نسخه بسته می‌شود.</p>
          <label className="exam-audience-option">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => C(e.target.checked)}
            />
            زمان، مخاطبان و نسخهٔ سؤال‌ها را بررسی کردم.
          </label>
          <button type="button" disabled={!confirmed || busy} onClick={publish}>
            {busy ? "در حال انتشار…" : "تأیید و انتشار"}
          </button>
        </dialog>
      </DialogPortal>
    </div>
  );
}
