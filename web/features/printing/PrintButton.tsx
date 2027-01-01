"use client";
import "./printing.css";
import { useEffect, useRef, useState } from "react";

function waitForFonts(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", cancelled); };
    const cancelled = () => { cleanup(); reject(Error("آماده‌سازی چاپ متوقف شد.")); };
    const timer = setTimeout(() => { cleanup(); reject(Error("فونت سند آماده نشد؛ دوباره تلاش کنید.")); }, 15000);
    signal.addEventListener("abort", cancelled, { once: true });
    if (signal.aborted) { cancelled(); return; }
    document.fonts.ready.then(() => { cleanup(); resolve(); }, () => { cleanup(); reject(Error("دریافت فونت سند انجام نشد.")); });
  });
}

function waitForImage(img: HTMLImageElement, signal: AbortSignal) {
  img.loading = "eager";
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      img.removeEventListener("load", loaded);
      img.removeEventListener("error", failed);
      signal.removeEventListener("abort", cancelled);
    };
    const loaded = () => {
      cleanup();
      if (img.naturalWidth) resolve();
      else reject(Error("یکی از تصاویر سند آماده نیست؛ دوباره تلاش کنید."));
    };
    const failed = () => {
      cleanup();
      reject(Error("یکی از تصاویر سند بارگذاری نشد؛ پیش از چاپ دوباره تلاش کنید."));
    };
    const cancelled = () => {
      cleanup();
      reject(Error("آماده‌سازی چاپ متوقف شد."));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(Error("دریافت تصویر طول کشید؛ دوباره تلاش کنید."));
    }, 15000);
    img.addEventListener("load", loaded);
    img.addEventListener("error", failed);
    signal.addEventListener("abort", cancelled, { once: true });
    if (signal.aborted) cancelled();
    else if (img.complete) loaded();
  });
}

export function PrintButton({
  label = "چاپ / ذخیرهٔ PDF",
  disabled = false,
}: {
  label?: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false), [error, fail] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function print() {
    if (pending.current || disabled) return;
    const abort = new AbortController();
    pending.current = abort;
    setBusy(true);
    fail("");
    // Capture this page's document before any asynchronous work. Navigating away
    // must never cause the destination page to open the print dialog.
    const documents = [...document.querySelectorAll<HTMLElement>("[data-print-document]")];
    try {
      if (!documents.length) throw Error("سند آمادهٔ چاپ پیدا نشد.");
      await Promise.all([
        waitForFonts(abort.signal),
        ...documents.flatMap((root) => [...root.querySelectorAll<HTMLImageElement>("img")])
          .map((img) => waitForImage(img, abort.signal)),
      ]);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (abort.signal.aborted) return;
      if (!documents.every((root) => root.isConnected)) throw Error("سند تغییر کرده است؛ چاپ را از صفحهٔ فعلی دوباره انتخاب کنید.");
      window.print();
    } catch (e) {
      if (!abort.signal.aborted) fail(e instanceof Error ? e.message : "آماده‌سازی چاپ انجام نشد.");
    } finally {
      pending.current = null;
      if (!abort.signal.aborted) setBusy(false);
      abort.abort();
    }
  }
  return <div className="print-action" data-no-print>
    <button type="button" disabled={disabled || busy} onClick={() => void print()}>{busy ? "در حال آماده‌سازی سند…" : label}</button>
    {busy && <span role="status">در انتظار آماده‌شدن فونت و تصاویر سند</span>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
