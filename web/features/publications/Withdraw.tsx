"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
export function Withdraw({
  center,
  id,
  revision,
}: {
  center: string;
  id: string;
  revision: number;
}) {
  const router = useRouter(),
    [open, O] = useState(false),
    [reason, R] = useState(""),
    [confirmed, C] = useState(false),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    request = useRef("");
  async function apply() {
    if (!confirmed || !reason.trim() || busy) return;
    B(true);
    E("");
    try {
      request.current ||= crypto.randomUUID();
      const r = await fetch(
          "/api/centers/" +
            encodeURIComponent(center) +
            "/calendar-publications/" +
            id +
            "/withdraw",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requestId: request.current,
              expectedRevision: revision,
              reason,
            }),
          },
        ),
        data = await r.json();
      if (!r.ok) throw Error(data.message || "لغو انجام نشد.");
      O(false);
      router.refresh();
    } catch (e) {
      E(e instanceof Error ? e.message : "تأیید لغو دریافت نشد.");
    } finally {
      B(false);
    }
  }
  return (
    <section className="publication-withdraw">
      <h2>لغو جلسات آیندهٔ این نسخه</h2>
      <p>
        فقط جلسه‌هایی که هنوز آغاز نشده‌اند لغو و رزروهایشان آزاد می‌شوند. جلسات
        گذشته یا در حال برگزاری و سابقهٔ نسخه محفوظ می‌مانند. نسخه‌های جایگزین و
        جبرانی مستقل‌اند و با لغو این نسخه لغو نمی‌شوند.
      </p>
      {!open ? (
        <button type="button" className="secondary" onClick={() => O(true)}>
          بررسی لغو جلسات آینده
        </button>
      ) : (
        <>
          <label>
            دلیل لغو
            <textarea
              value={reason}
              maxLength={1500}
              disabled={busy}
              onChange={(e) => {
                R(e.target.value);
                request.current = "";
              }}
            />
          </label>
          <label className="weekly-checkbox">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => C(e.target.checked)}
              disabled={busy}
            />
            لغو همهٔ جلسات آیندهٔ همین نسخه و آزادشدن رزروها را تأیید می‌کنم.
          </label>
          {error && (
            <p className="weekly-error" role="alert">
              {error}
            </p>
          )}
          <div>
            <button
              type="button"
              disabled={busy || !confirmed || !reason.trim()}
              onClick={() => void apply()}
            >
              {busy ? "در حال ثبت…" : "لغو قطعی جلسات آینده"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => O(false)}
            >
              انصراف
            </button>
          </div>
        </>
      )}
    </section>
  );
}
