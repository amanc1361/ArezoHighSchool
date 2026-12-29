"use client";
import { useId, useRef, useState } from "react";
import type { components } from "../identity/schema";
import { kinds } from "../questions/formats";
import { ReferencePreview } from "../questions/ReferencePreview";
import { DialogPortal } from "../../components/overlays/DialogPortal";
type S = components["schemas"];
export type Answer = {
  selected?: string[];
  values?: Record<string, string | boolean>;
  pairs?: Record<string, string>;
  text?: string;
  fileIds?: string[];
} | null;
export function AnswerFields({
  q,
  answer,
  change,
  files,
  upload,
  busy,
  imageBase,
  center,
  fileBase,
}: {
  q: S["ExamQuestion"];
  answer: Answer;
  change: (a: Answer) => void;
  files: S["AttemptFile"][];
  upload: (file: File, request: string) => Promise<boolean>;
  busy: boolean;
  imageBase: string;
  center: string;
  fileBase: string;
}) {
  const id = useId(),
    dialog = useRef<HTMLDialogElement>(null),
    [pending, P] = useState<{ file: File; request: string } | null>(null);
  const kind = q.kind!,
    family = kinds[kind].family;
  const a = answer ?? {};
  return (
    <div className="stack">
      {q.reference && (
        <ReferencePreview
          value={q.reference}
          center={center}
          imageBase={imageBase}
        />
      )}
      {q.imageId && (
        <>
          <button
            type="button"
            className="question-image-trigger"
            onClick={() => dialog.current?.showModal()}
            aria-label="بزرگ‌نمایی تصویر سؤال"
          >
            <img src={imageBase + q.imageId} alt={q.alt} />
          </button>
          <DialogPortal>
            <dialog ref={dialog} className="question-image-dialog">
              <button type="button" onClick={() => dialog.current?.close()}>
                بستن تصویر
              </button>
              <img src={imageBase + q.imageId} alt={q.alt} />
            </dialog>
          </DialogPortal>
        </>
      )}
      <p className="candidate-prose candidate-prompt">{q.prompt}</p>
      <fieldset disabled={busy} className="candidate-answer">
        <legend>پاسخ شما — {kinds[kind].label}</legend>
        {family === "choice" &&
          (q.body as S["QuestionChoiceBody"]).options.map((o, index) => (
            <div className="candidate-choice" key={o.id}>
              <span className="candidate-choice-letter" aria-hidden="true">{["الف","ب","ج","د","ه","و"][index] ?? (index+1).toLocaleString("fa")}</span>
              <input
                id={id + o.id}
                name={id + "choice"}
                type={kind === "multiple_choice" ? "checkbox" : "radio"}
                checked={a.selected?.includes(o.id) ?? false}
                onChange={(e) =>
                  change({
                    selected:
                      kind === "multiple_choice"
                        ? e.target.checked
                          ? [...(a.selected ?? []), o.id]
                          : (a.selected ?? []).filter((v) => v !== o.id)
                        : [o.id],
                  })
                }
              />
              <label htmlFor={id + o.id}>{o.text}</label>
              {a.selected?.includes(o.id) && <span className="candidate-choice-mark" aria-hidden="true">✓ انتخاب شد</span>}
            </div>
          ))}
        {family === "truth" &&
          (q.body as S["QuestionTruthBody"]).parts.map((p) => (
            <fieldset key={p.id}>
              <legend>{p.text}</legend>
              {([true, false] as const).map((v) => (
                <div className="candidate-choice" key={String(v)}>
                  <input
                    id={id + p.id + String(v)}
                    name={id + p.id}
                    type="radio"
                    checked={a.values?.[p.id] === v}
                    onChange={() =>
                      change({ values: { ...a.values, [p.id]: v } })
                    }
                  />
                  <label htmlFor={id + p.id + String(v)}>
                    {v ? "درست" : "نادرست"}
                  </label>
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  const values = { ...a.values };
                  delete values[p.id];
                  change({ values });
                }}
              >
                پاک‌کردن پاسخ این گزاره
              </button>
            </fieldset>
          ))}
        {family === "text" &&
          (q.body as S["QuestionTextBody"]).parts.map((p) => (
            <div className="stack" key={p.id}>
              <label htmlFor={id + p.id}>{p.label}</label>
              <input
                id={id + p.id}
                name={p.id}
                autoComplete="off"
                maxLength={4000}
                value={String(a.values?.[p.id] ?? "")}
                onChange={(e) =>
                  change({ values: { ...a.values, [p.id]: e.target.value } })
                }
              />
            </div>
          ))}
        {family === "matching" &&
          (q.body as S["QuestionMatchBody"]).left.map((p) => (
            <div className="stack" key={p.id}>
              <label htmlFor={id + p.id}>{p.text}</label>
              <select
                id={id + p.id}
                name={p.id}
                value={a.pairs?.[p.id] ?? ""}
                onChange={(e) => {
                  const pairs = { ...a.pairs };
                  if (e.target.value) pairs[p.id] = e.target.value;
                  else delete pairs[p.id];
                  change({ pairs });
                }}
              >
                <option value="">بدون پاسخ</option>
                {(q.body as S["QuestionMatchBody"]).right.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.text}
                  </option>
                ))}
              </select>
            </div>
          ))}
        {family === "written" && (
          <>
            {(q.body as S["QuestionWrittenBody"]).maxCharacters > 0 && (
              <>
                <label htmlFor={id + "text"}>پاسخ متنی</label>
                <textarea
                  id={id + "text"}
                  name="text"
                  rows={8}
                  value={a.text ?? ""}
                  maxLength={(q.body as S["QuestionWrittenBody"]).maxCharacters}
                  onChange={(e) =>
                    change({ text: e.target.value, fileIds: a.fileIds ?? [] })
                  }
                />
              </>
            )}
            {(q.body as S["QuestionWrittenBody"]).maxFiles > 0 && (
              <>
                <p id={id + "help"}>
                  PNG، JPEG یا PDF؛ هر فایل حداکثر ۸ مگابایت. حداکثر{" "}
                  {(q.body as S["QuestionWrittenBody"]).maxFiles.toLocaleString(
                    "fa",
                  )}{" "}
                  فایل را به پاسخ پیوست کنید. پس از بارگذاری، پاسخ را ذخیره
                  کنید.
                </p>
                <label htmlFor={id + "file"}>انتخاب فایل پاسخ</label>
                <input
                  id={id + "file"}
                  name="file"
                  type="file"
                  accept="image/png,image/jpeg,application/pdf"
                  aria-describedby={id + "help"}
                  onChange={(e) =>
                    P(
                      e.target.files?.[0]
                        ? {
                            file: e.target.files[0],
                            request: crypto.randomUUID(),
                          }
                        : null,
                    )
                  }
                />
                {pending && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await upload(pending.file, pending.request)) P(null);
                    }}
                  >
                    بارگذاری فایل انتخاب‌شده
                  </button>
                )}
                {files.map((f) => (
                  <div key={f.id} className="candidate-file">
                    <input
                      id={id + f.id}
                      name="attachedFile"
                      type="checkbox"
                      checked={a.fileIds?.includes(f.id) ?? false}
                      onChange={(e) =>
                        change({
                          text: a.text ?? "",
                          fileIds: e.target.checked
                            ? [...(a.fileIds ?? []), f.id]
                            : (a.fileIds ?? []).filter((v) => v !== f.id),
                        })
                      }
                    />
                    <label htmlFor={id + f.id}>{f.name}</label>
                    <a href={fileBase + f.id} download>
                      دریافت {f.name}
                    </a>
                  </div>
                ))}
              </>
            )}
          </>
        )}
        <button type="button" onClick={() => change(null)}>
          پاک‌کردن پاسخ سؤال
        </button>
      </fieldset>
    </div>
  );
}
