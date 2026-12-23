"use client";
import { useEffect, useRef, useState } from "react";
export function useCommand() {
  const [busy, B] = useState(false),
    [uncertain, U] = useState(false),
    [error, E] = useState(""),
    [status, S] = useState<number | null>(null);
  const inflight = useRef(false);
  const pending = useRef<{ url: string; body: unknown; method: "POST" | "PUT" } | null>(null);
  useEffect(() => {
    if (!uncertain) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest("a[href]") &&
        !e.target.closest("a[download]")
      ) {
        e.preventDefault();
        e.stopPropagation();
        E("ابتدا نتیجهٔ درخواست را پیگیری کنید.");
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [uncertain]);
  async function send<T>(url: string, body: unknown, method: "POST" | "PUT" = "POST"): Promise<T | null> {
    if (inflight.current) return null;
    if (pending.current && (pending.current.url !== url || pending.current.method !== method || JSON.stringify(pending.current.body) !== JSON.stringify(body))) {
      E("ابتدا نتیجهٔ درخواست قبلی را با همان اطلاعات پیگیری کنید.");
      return null;
    }
    inflight.current = true;
    B(true);
    E("");
    S(null);
    U(true);
    pending.current = { url, body: JSON.parse(JSON.stringify(body)), method };
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 30000);
    try {
      const r = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
      S(r.status);
      const d = await r.json().catch(() => null);
      if (!r.ok) {
        // A timeout or server failure may occur after the transaction commits.
        // Keep the exact command available for an idempotent retry.
        if (r.status >= 500 || r.status === 408) {
          throw Error(d?.message || "نتیجهٔ ثبت دریافت نشد؛ همان درخواست را پیگیری کنید.");
        }
        U(false);
        pending.current = null;
        throw Error(d?.message || "ثبت انجام نشد.");
      }
      if (d === null) throw Error("پاسخ ثبت کامل دریافت نشد؛ همان درخواست را پیگیری کنید.");
      U(false);
      pending.current = null;
      return d;
    } catch (e) {
      E(abort.signal.aborted ? "مهلت دریافت پاسخ تمام شد؛ همان درخواست را پیگیری کنید." : e instanceof Error ? e.message : "نتیجهٔ ثبت دریافت نشد.");
      return null;
    } finally {
      clearTimeout(timeout);
      inflight.current = false;
      B(false);
    }
  }
  return {
    busy,
    uncertain,
    error,
    setError: E,
    status,
    send,
    retry: <T>() =>
      pending.current
        ? send<T>(pending.current.url, pending.current.body, pending.current.method)
        : Promise.resolve(null),
  };
}
