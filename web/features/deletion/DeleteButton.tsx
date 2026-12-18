"use client";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { DialogPortal } from "../../components/overlays/DialogPortal";
import type { components } from "../identity/schema";
const Permissions = createContext<string[]>([]);
const Notice = createContext<(message: string) => void>(() => {});
export function DeletionProvider({
  permissions,
  children,
}: {
  permissions: string[];
  children: ReactNode;
}) {
  const [notice, setNotice] = useState("");
  return (
    <Notice.Provider value={setNotice}>
      <Permissions.Provider value={permissions}>
        {children}
      </Permissions.Provider>
      {notice && (
        <div className="record-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            aria-label="بستن پیام"
            onClick={() => setNotice("")}
          >
            ×
          </button>
        </div>
      )}
    </Notice.Provider>
  );
}
const permission: Record<string, string> = {
  "weekly-plans": "calendar.weekly.delete",
  "bell-patterns": "calendar.bells.delete",
  "session-drafts": "calendar.drafts.delete",
  "calendar-blackouts": "calendar.constraints.delete",
  "guardian-links": "guardians.delete",
  enrollments: "enrollment.delete",
  "class-memberships": "enrollment.delete",
  "unit-selections": "enrollment.delete",
  catalog: "education.delete",
  years: "education.delete",
  periods: "education.delete",
  curriculum: "education.delete",
  instructors: "education.delete",
  "resource-definitions": "education.delete",
  spaces: "education.delete",
  classes: "education.delete",
  offerings: "education.delete",
  questions: "questions.delete",
  "question-references": "questions.delete",
  "question-images": "questions.delete",
  exams: "exams.delete",
  members: "members.delete",
  invitations: "members.delete",
  roles: "roles.delete",
  groups: "groups.delete",
  "site-media": "site.delete",
};
type Preview = components["schemas"]["DeletionPreview"];
export function DeleteButton({
  center,
  resource,
  recordKey,
  recordTitle,
  restore = false,
  redirectTo,
  onSuccess,
}: {
  center: string;
  resource: string;
  recordKey: string;
  recordTitle?: string;
  restore?: boolean;
  redirectTo?: string;
  onSuccess?: () => void;
}) {
  const notify = useContext(Notice);
  const grants = useContext(Permissions),
    dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [stale, setStale] = useState(false);
  const request = useRef("");
  if (!recordKey || !grants.includes(permission[resource])) return null;
  const action = restore ? "restore" : "delete",
    verb = restore ? "بازیابی" : "حذف";
  const url = `/api/centers/${encodeURIComponent(center)}/deletions/${encodeURIComponent(resource)}/${encodeURIComponent(recordKey)}`;
  async function load() {
    setLoading(true);
    setError("");
    setPreview(null);
    setConfirmed(false);
    setStale(false);
    request.current = crypto.randomUUID();
    try {
      const r = await fetch(url + "?action=" + action, { cache: "no-store" });
      const data = await r.json();
      if (!r.ok) throw Error(data.message || "دریافت اطلاعات ممکن نشد.");
      setPreview(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "دریافت اطلاعات ممکن نشد.");
    } finally {
      setLoading(false);
    }
  }
  async function apply() {
    if (!preview?.allowed || !confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url + (restore ? "/restore" : ""), {
        method: restore ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.current,
          token: preview.token,
        }),
      });
      if (!r.ok) {
        const data = await r.json();
        setStale(r.status === 409);
        throw Error(data.message || "عملیات انجام نشد.");
      }
      const owner = trigger.current?.closest(".record-list");
      dialog.current?.close();
      if (!onSuccess && !redirectTo) owner?.querySelector<HTMLHeadingElement>(".record-list-context h2")?.focus({ preventScroll: true });
      notify(verb + " «" + preview.title.slice(0, 100) + "» انجام شد.");
      if (onSuccess) onSuccess();
      else if (redirectTo) {
        router.replace(redirectTo);
        router.refresh();
      } else router.refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "تأیید دریافت نشد؛ برای بررسی همان درخواست دوباره تلاش کنید.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={restore ? "record-restore" : "record-delete"}
        aria-label={recordTitle ? verb + " «" + recordTitle + "»" : undefined}
        onClick={() => {
          dialog.current?.showModal();
          void load();
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {restore ? (
            <>
              <path d="M3 10a9 9 0 1 1 2.4 8.1M3 4v6h6" />
              <path d="M12 7v5l3 2" />
            </>
          ) : (
            <>
              <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" />
            </>
          )}
        </svg>
        <span>{verb}</span>
      </button>
      <DialogPortal>
        <dialog
          ref={dialog}
          className="record-dialog"
          aria-label={verb + " «" + (preview?.label || recordTitle || "رکورد") + "»"}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <header>
            <div>
              <span className="record-eyebrow">
                {restore ? "بازگرداندن اطلاعات" : "مدیریت امن اطلاعات"}
              </span>
              <h2>
                {verb} {preview?.label || "رکورد"}
              </h2>
            </div>
            <button
              type="button"
              className="record-close"
              aria-label="بستن پنجره"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </header>
          <div className="record-dialog-body" aria-busy={loading || busy}>
            {loading && <p role="status">در حال بررسی رکورد و وابستگی‌ها…</p>}
            {preview && (
              <>
                <div className="record-target">
                  <small>رکورد انتخاب‌شده</small>
                  <strong>{preview.title}</strong>
                </div>
                {preview.blockers.length > 0 && (
                  <div className="record-blockers" role="status">
                    <strong>{verb} در وضعیت فعلی ممکن نیست</strong>
                    <ul>
                      {preview.blockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <ul className="record-effects">
                  {preview.effects.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
                {preview.allowed && (
                  <label className="record-confirm">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={busy || stale}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    <span>
                      پیامدهای بالا را بررسی کردم و {verb} این رکورد را تأیید
                      می‌کنم.
                    </span>
                  </label>
                )}
              </>
            )}
            {error && (
              <p className="record-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <footer>
            <button
              type="button"
              className="record-cancel"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              انصراف
            </button>
            {stale || (!loading && !preview) ? (
              <button
                type="button"
                className="button"
                onClick={() => void load()}
              >
                بررسی دوباره
              </button>
            ) : (
              <button
                type="button"
                className={restore ? "button" : "record-danger"}
                disabled={loading || busy || !confirmed || !preview?.allowed}
                onClick={() => void apply()}
              >
                {busy ? "در حال ثبت…" : verb + " رکورد"}
              </button>
            )}
          </footer>
        </dialog>
      </DialogPortal>
    </>
  );
}
