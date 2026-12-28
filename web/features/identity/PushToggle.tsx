"use client";
import { useEffect, useState } from "react";

type State =
  | "loading"
  | "unsupported"
  | "denied"
  | "not-configured"
  | "off"
  | "on";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const hints: Record<State, string> = {
  loading: "در حال بررسی وضعیت اعلان مرورگر…",
  unsupported:
    "مرورگر این دستگاه اعلان پوش را پشتیبانی نمی‌کند. در آیفون ابتدا سایت را به صفحهٔ اصلی اضافه کنید و از همان‌جا وارد شوید.",
  denied:
    "اجازهٔ اعلان در مرورگر رد شده است؛ از تنظیمات مرورگر برای این سایت اجازهٔ «اعلان‌ها» را فعال کنید.",
  "not-configured":
    "اعلان مرورگر هنوز روی سرور فعال نشده است؛ پس از تنظیم کلیدهای VAPID توسط مدیر سامانه در دسترس خواهد بود.",
  off: "اعلان حضور و غیاب، نمره و تغییر جلسه حتی وقتی صفحه بسته است روی این دستگاه می‌رسد.",
  on: "روی این دستگاه فعال است؛ اعلان‌ها حتی وقتی صفحه بسته است می‌رسند.",
};

export function PushToggle({
  center,
  prefOn,
  onPref,
}: {
  center: string;
  prefOn: boolean;
  onPref: (on: boolean) => void;
}) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [devices, setDevices] = useState(0);
  const base =
    "/api/centers/" + encodeURIComponent(center) + "/notifications/push";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        if (!cancelled) setState("unsupported");
        return;
      }
      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        const r = await fetch(
          base + "?endpoint=" + encodeURIComponent(subscription?.endpoint || ""),
        );
        if (!r.ok) throw new Error();
        const status = await r.json();
        if (cancelled) return;
        setDevices(status.devices || 0);
        if (!status.configured) setState("not-configured");
        else if (Notification.permission === "denied") setState("denied");
        else setState(subscription && status.subscribed ? "on" : "off");
      } catch {
        if (!cancelled) setState("off");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center]);

  async function enable() {
    setBusy(true);
    setError("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const status = await (await fetch(base)).json();
      if (!status.configured) {
        setState("not-configured");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(status.publicKey),
        }));
      const r = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!r.ok) throw new Error();
      setState("on");
      setDevices((d) => d + 1);
      onPref(true);
    } catch {
      setError("فعال‌کردن اعلان مرورگر انجام نشد؛ دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await fetch(base, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        await subscription.unsubscribe();
      }
      setState("off");
      setDevices((d) => Math.max(0, d - 1));
      onPref(false);
    } catch {
      setError("غیرفعال‌کردن اعلان مرورگر انجام نشد؛ دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }

  const on = state === "on" && prefOn;
  const disabled =
    busy || state === "loading" || state === "unsupported" ||
    state === "denied" || state === "not-configured";
  return (
    <div className="profile-toggle profile-push">
      <span>
        <strong>اعلان مرورگر (پوش)</strong>
        <small>{error || hints[state]}</small>
        {state === "on" && devices > 1 && (
          <small>
            روی {devices.toLocaleString("fa-IR")} دستگاه فعال است.
          </small>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label="اعلان مرورگر"
        checked={on}
        disabled={disabled}
        onChange={(e) => (e.target.checked ? enable() : disable())}
      />
      <span className="profile-switch" aria-hidden />
    </div>
  );
}
