"use client";
import { RecordActions } from "../../features/deletion/RecordActions";
import { DeleteButton } from "../../features/deletion/DeleteButton";
import { DialogPortal } from "../overlays/DialogPortal";
import { useRef, useState, type ReactNode, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useSoftReload } from "../../features/workspace/SoftReload";
export function RecordDialog<T extends { id: string; revision: number }>({
  center,
  resource,
  initial,
  title,
  trigger,
  fields,
  validate,
  endpoint,
  deleteResource,
  afterSave,
  toPayload,
  appearance,
  size = "default",
}: {
  center: string;
  resource: string;
  initial: T;
  title: string;
  trigger: string;
  fields: (value: T, set: (v: T) => void) => ReactNode;
  validate?: (v: T) => string;
  endpoint?: string;
  deleteResource?: string;
  afterSave?: string;
  toPayload?: (v: T) => unknown;
  appearance?: "primary" | "secondary";
  size?: "default" | "wide";
}) {
  const softReload = useSoftReload();
  const dialog = useRef<HTMLDialogElement>(null),
    request = useRef<string | null>(null),
    router = useRouter();
  const [value, setValue] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [stale, setStale] = useState(false),
    [saved, setSaved] = useState(false),
    [generation, setGeneration] = useState(0),
    [opened, setOpened] = useState(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);
  function close() {
    if (busy) return;
    if (dirty && !saved && !confirm("تغییرات ذخیره نشده است. فرم بسته شود؟"))
      return;
    dialog.current?.close();
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    const issue = validate?.(value);
    if (issue) {
      setError(issue);
      return;
    }
    setBusy(true);
    setError("");
    request.current ??= crypto.randomUUID();
    try {
      const r = await fetch(
        endpoint ??
          "/api/centers/" +
            encodeURIComponent(center) +
            "/education/" +
            resource +
            (initial.id ? "/" + initial.id : ""),
        {
          method: initial.id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: request.current,
            expectedRevision: initial.revision,
            value: toPayload ? toPayload(value) : value,
          }),
        },
      );
      if (!r.ok) {
        setError((await r.json()).message);
        setStale(r.status === 409);
        return;
      }
      setSaved(true);
      dialog.current?.close();
      if (afterSave) router.push(afterSave);
      router.refresh();
    } catch {
      setError(
        "تأیید ذخیره دریافت نشد. دوباره ذخیره را بزنید تا وضعیت همان درخواست بررسی شود.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <RecordActions>
        <button
          type="button"
          className={
            initial.id || appearance === "secondary"
              ? "education-edit"
              : "button"
          }
          onClick={() => {
            setValue(initial);
            setError("");
            setStale(false);
            setSaved(false);
            request.current = null;
            setGeneration((n) => n + 1);
            setOpened(true);
            dialog.current?.showModal();
          }}
        >
          {trigger}
        </button>
        {initial.id && (
          <DeleteButton
            center={center}
            resource={deleteResource ?? resource}
            recordKey={initial.id}
          />
        )}
      </RecordActions>
      <DialogPortal>
        <dialog
          ref={dialog}
          className={
            "education-dialog" + (size === "wide" ? " record-dialog-wide" : "")
          }
          aria-label={title}
          onClose={() => setOpened(false)}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <form onSubmit={save}>
            <header>
              <div>
                <small>{initial.id ? "ویرایش اطلاعات" : "تعریف جدید"}</small>
                <h2>{title}</h2>
              </div>
              <button
                type="button"
                aria-label="بستن فرم"
                className="education-close"
                onClick={close}
              >
                ×
              </button>
            </header>
            <div className="dialog-scroll">
              <fieldset
                key={generation}
                disabled={busy || stale}
                className="education-fields"
              >
                {opened &&
                  fields(value, (next) => {
                    setValue(next);
                    request.current = null;
                    setError("");
                  })}
              </fieldset>
            </div>
            <footer>
              <p role="status">
                {error || "اطلاعات در محدودهٔ همین مرکز ذخیره می‌شود."}
              </p>
              <div>
                <button
                  type="button"
                  className="education-secondary"
                  disabled={busy}
                  onClick={close}
                >
                  انصراف
                </button>
                {stale ? (
                  <button type="button" onClick={() => softReload()}>
                    بازخوانی اطلاعات
                  </button>
                ) : (
                  <button disabled={busy}>
                    {busy ? "در حال ذخیره…" : "ذخیرهٔ اطلاعات"}
                  </button>
                )}
              </div>
            </footer>
          </form>
        </dialog>
      </DialogPortal>
    </>
  );
}
