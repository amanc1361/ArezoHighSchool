"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import "../../components/forms/record-picker.css";
import { ReferencePreview } from "./ReferencePreview";
type S = components["schemas"];
const empty: S["QuestionReferenceData"] = {
  title: "",
  text: "",
  imageId: "",
  alt: "",
  source: "",
};
export function ReferenceEditor({
  center,
  initial,
}: {
  center: string;
  initial?: S["QuestionReferenceRecord"];
}) {
  const softReload = useSoftReload();
  const router = useRouter(),
    [value, V] = useState<S["QuestionReferenceData"]>(
      initial
        ? {
            title: initial.title,
            text: initial.text,
            imageId: initial.imageId,
            alt: initial.alt,
            source: initial.source,
          }
        : empty,
    ),
    [version, Version] = useState(initial),
    [busy, B] = useState(false),
    [stale, Stale] = useState(false),
    [message, M] = useState("");
  const [dirty, Dirty] = useState(false);
  useUnsavedChanges(dirty, M);
  const request = useRef<string | null>(null),
    heading = useRef<HTMLParagraphElement>(null);
  const root = `/api/centers/${encodeURIComponent(center)}/questions`;
  const edit = (patch: Partial<S["QuestionReferenceData"]>) => {
    V((v) => ({ ...v, ...patch }));
    Dirty(true);
    request.current = null;
    M("");
  };
  function fail(s: string) {
    M(s);
    requestAnimationFrame(() => heading.current?.focus());
  }
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      fail("تصویر باید حداکثر ۳ مگابایت باشد.");
      return;
    }
    B(true);
    const form = new FormData();
    form.set("image", file);
    try {
      const r = await fetch(root + "/images", { method: "POST", body: form });
      const data = await r.json();
      if (!r.ok) throw Error(data.message);
      edit({ imageId: data.id });
    } catch (e) {
      fail(e instanceof Error ? e.message : "تصویر ارسال نشد.");
    } finally {
      B(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!value.text.trim() && !value.imageId) {
      fail("متن مرجع یا تصویر آن را وارد کنید.");
      return;
    }
    if (!request.current) request.current = crypto.randomUUID();
    B(true);
    try {
      const r = await fetch(
        root + "/references" + (version ? "/" + version.id : ""),
        {
          method: version ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: request.current,
            expectedVersion: version?.version || 0,
            value,
          }),
        },
      );
      const data = await r.json();
      if (!r.ok) {
        Stale(r.status === 409);
        throw Error(data.message);
      }
      Version(data);
      Dirty(false);
      request.current = null;
      M("نسخهٔ " + data.version.toLocaleString("fa") + " ذخیره شد.");
      if (!version)
        router.replace(`/workspace/${center}/questions/references/${data.id}`);
      else router.refresh();
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message
          : "تأیید ذخیره دریافت نشد؛ دوباره تلاش کنید.",
      );
    } finally {
      B(false);
    }
  }
  return (
    <div className="question-studio">
      <form
        className="question-edit"
        aria-label="تألیف مرجع مشترک"
        onSubmit={save}
        action={root + "/references"}
        method="post"
      >
        <fieldset disabled={busy || stale}>
          <legend className="ui-visually-hidden">متن و تصویر مرجع</legend>
          <section className="question-section">
            <label>
              عنوان مرجع
              <input
                name="title"
                required
                maxLength={300}
                value={value.title}
                onChange={(e) => edit({ title: e.target.value })}
              />
            </label>
            <label>
              متن مرجع
              <textarea
                aria-label="متن مرجع"
                name="text"
                rows={7}
                maxLength={20000}
                value={value.text}
                onChange={(e) => edit({ text: e.target.value })}
              />
            </label>
            <div className="question-upload">
              <label className="question-file-picker">
                تصویر مرجع
                <input
                  aria-label="تصویر مرجع"
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => void upload(e.target.files?.[0])}
                />
              </label>
              <small>PNG یا JPEG · حداکثر ۳ مگابایت</small>
            </div>
            {value.imageId && (
              <>
                <label>
                  توضیح تصویر مرجع
                  <input
                    required
                    maxLength={2000}
                    value={value.alt}
                    onChange={(e) => edit({ alt: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => edit({ imageId: "", alt: "" })}
                >
                  برداشتن تصویر مرجع
                </button>
              </>
            )}
            <label>
              منبع مرجع
              <input
                maxLength={2000}
                name="source"
                value={value.source}
                onChange={(e) => edit({ source: e.target.value })}
              />
            </label>
          </section>
        </fieldset>
        <div className="question-save">
          <p role="status" ref={heading} tabIndex={-1}>
            {message ||
              "ویرایش، نسخهٔ تازه می‌سازد؛ سؤال‌های قبلی تغییر نمی‌کنند."}
          </p>
          <button type="submit" disabled={busy || stale}>
            {busy ? "در حال ذخیره…" : "ذخیرهٔ نسخهٔ مرجع"}
          </button>
          {dirty && !busy && (
            <button
              type="button"
              onClick={() => {
                V(
                  version
                    ? {
                        title: version.title,
                        text: version.text,
                        imageId: version.imageId,
                        alt: version.alt,
                        source: version.source,
                      }
                    : empty,
                );
                Dirty(false);
                request.current = null;
                M("");
              }}
            >
              صرف‌نظر از تغییرات مرجع
            </button>
          )}
          {stale && (
            <button type="button" onClick={() => softReload()}>
              بازخوانی نسخهٔ مرجع
            </button>
          )}
        </div>
      </form>
      <ReferencePreview
        center={center}
        value={{
          id: version?.id || "",
          version: version?.version || 1,
          ...value,
        }}
      />
    </div>
  );
}
