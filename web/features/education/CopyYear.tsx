"use client";
import { DialogPortal } from "../../components/overlays/DialogPortal";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Year, Page, CopyPreview } from "./types";
export function CopyYear({ center, target }: { center: string; target: Year }) {
  const dialog = useRef<HTMLDialogElement>(null),
    request = useRef<string | null>(null),
    router = useRouter(),
    [years, setYears] = useState<Page<Year> | null>(null),
    [page, setPage] = useState(1),
    [source, setSource] = useState(""),
    [preview, setPreview] = useState<CopyPreview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  const root = "/api/centers/" + encodeURIComponent(center) + "/education";
  async function load(n: number) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(root + "/years?page=" + n);
      if (!r.ok) throw Error();
      setYears(await r.json());
      setPage(n);
    } catch {
      setError("سال‌ها دریافت نشدند. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }
  async function check() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(
        root + "/copy?" + new URLSearchParams({ source, target: target.id }),
      );
      const data = await r.json();
      if (!r.ok) {
        setError(data.message);
        return;
      }
      setPreview(data);
      setConfirmed(false);
      request.current = null;
    } catch {
      setError("پیش‌نمایش دریافت نشد.");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!preview || !confirmed) return;
    setBusy(true);
    request.current ??= crypto.randomUUID();
    try {
      const r = await fetch(root + "/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.current,
          sourceId: source,
          targetId: target.id,
          token: preview.token,
        }),
      });
      if (!r.ok) {
        setError((await r.json()).message);
        if (r.status === 409) setPreview(null);
        return;
      }
      dialog.current?.close();
      router.refresh();
    } catch {
      setError("تأیید کپی دریافت نشد. دوباره همان دکمه را بزنید.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="education-secondary"
        onClick={() => {
          setSource("");
          setPreview(null);
          setError("");
          dialog.current?.showModal();
          load(1);
        }}
      >
        کپی برنامه از سال دیگر
      </button>
      <DialogPortal>
        <dialog
          ref={dialog}
          className="education-dialog"
          aria-label={"کپی به " + target.title}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <header>
            <div>
              <small>انتقال ساختار برنامهٔ درسی</small>
              <h2>کپی به {target.title}</h2>
            </div>
            <button
              type="button"
              className="education-close"
              aria-label="بستن کپی"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </header>
          <div className="education-fields">
            <p className="education-form-intro">
              فقط ردیف‌های فعال برنامهٔ درسی با شناسه‌های جدید کپی می‌شوند.
              ثبت‌نام، جلسات، نمره، حضور و پرداخت منتقل نمی‌شوند. مقصد باید
              برنامهٔ درسی خالی داشته باشد.
            </p>
            <label>
              سال مبدأ
              <select
                value={source}
                disabled={busy}
                onChange={(e) => {
                  setSource(e.target.value);
                  setPreview(null);
                }}
              >
                <option value="">سال را انتخاب کنید</option>
                {years?.items
                  .filter((y) => y.id !== target.id)
                  .map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.title}
                    </option>
                  ))}
              </select>
            </label>
            {years && years.total > years.pageSize && (
              <div className="education-inline">
                <button
                  disabled={busy || page === 1}
                  onClick={() => load(page - 1)}
                >
                  سال‌های قبلی
                </button>
                <span>صفحهٔ {page.toLocaleString("fa")}</span>
                <button
                  disabled={busy || page * years.pageSize >= years.total}
                  onClick={() => load(page + 1)}
                >
                  سال‌های بعدی
                </button>
              </div>
            )}
            <button type="button" disabled={!source || busy} onClick={check}>
              بررسی و پیش‌نمایش کپی
            </button>
            {preview && (
              <div className="education-copy-preview">
                <h3>
                  {preview.items.length.toLocaleString("fa")} ردیف برنامهٔ درسی
                </h3>
                <p>
                  ساعات نظری، عملی، طول جلسه و نیازهای فضا و تجهیزات کپی
                  می‌شوند. دوره‌های سال مقصد مطابق تعریف خود مقصد باقی می‌مانند.
                </p>
                <table>
                  <thead>
                    <tr>
                      <th>درس</th>
                      <th>رشته و پایه</th>
                      <th>دقیقهٔ مصوب</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.items.map((v) => (
                      <tr key={v.id}>
                        <td>{v.courseTitle}</td>
                        <td>
                          {v.trackTitle} · {v.gradeTitle}
                        </td>
                        <td>
                          {(
                            v.theoryMinutes + v.practicalMinutes
                          ).toLocaleString("fa")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {preview.blockers.map((x) => (
                  <p key={x} role="alert">
                    {x}
                  </p>
                ))}
                {!preview.blockers.length && (
                  <label className="education-toggle">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    مبدأ و مقصد و موارد قابل انتقال را بررسی کرده‌ام.
                  </label>
                )}
              </div>
            )}
            <p role="status">{error}</p>
          </div>
          <footer>
            <button
              disabled={
                busy || !preview || preview.blockers.length > 0 || !confirmed
              }
              onClick={copy}
            >
              {busy ? "در حال بررسی…" : "تأیید و کپی برنامه"}
            </button>
          </footer>
        </dialog>
      </DialogPortal>
    </>
  );
}
