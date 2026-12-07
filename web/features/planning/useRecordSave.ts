"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
export function useRecordSave<T extends { id: string; revision: number }>({
  center,
  resource,
  initial,
  back,
}: {
  center: string;
  resource: string;
  initial: T;
  back: string;
}) {
  const router = useRouter(),
    [record, setRecord] = useState(initial),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [stale, setStale] = useState(false),
    [message, setMessage] = useState(""),
    request = useRef<string | null>(null);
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
  function edit(patch: Partial<T>) {
    setRecord((v) => ({ ...v, ...patch }));
    setDirty(true);
    request.current = null;
    setMessage("");
  }
  async function save() {
    setBusy(true);
    setMessage("");
    request.current ??= crypto.randomUUID();
    try {
      const r = await fetch(
        "/api/centers/" +
          encodeURIComponent(center) +
          "/education/" +
          resource +
          (record.id ? "/" + record.id : ""),
        {
          method: record.id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: request.current,
            expectedRevision: record.revision,
            value: record,
          }),
        },
      );
      if (!r.ok) {
        setMessage((await r.json()).message);
        setStale(r.status === 409);
        return;
      }
      const saved: T = await r.json();
      setRecord(saved);
      setDirty(false);
      request.current = null;
      setMessage("اطلاعات در سرور ذخیره شد.");
      if (!record.id) router.replace(back + "/" + saved.id);
      else router.refresh();
    } catch {
      setMessage(
        "تأیید ذخیره دریافت نشد. دوباره همان دکمه را بزنید تا وضعیت درخواست بررسی شود.",
      );
    } finally {
      setBusy(false);
    }
  }
  return { record, edit, dirty, busy, stale, message, setMessage, save };
}
