"use client";
import { useEffect, useRef, useState } from "react";
export function useCommand() {
  const [busy, B] = useState(false),
    [uncertain, U] = useState(false),
    [error, E] = useState("");
  const inflight = useRef(false);
  const pending = useRef<{ url: string; body: unknown } | null>(null);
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
  async function send<T>(url: string, body: unknown): Promise<T | null> {
    if (inflight.current) return null;
    inflight.current = true;
    B(true);
    E("");
    U(true);
    pending.current = { url, body };
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) {
        U(false);
        pending.current = null;
        throw Error(d.message || "ثبت انجام نشد.");
      }
      U(false);
      pending.current = null;
      return d;
    } catch (e) {
      E(e instanceof Error ? e.message : "نتیجهٔ ثبت دریافت نشد.");
      return null;
    } finally {
      inflight.current = false;
      B(false);
    }
  }
  return {
    busy,
    uncertain,
    error,
    setError: E,
    send,
    retry: <T>() =>
      pending.current
        ? send<T>(pending.current.url, pending.current.body)
        : Promise.resolve(null),
  };
}
