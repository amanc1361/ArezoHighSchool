"use client";
import { useEffect, useState } from "react";
import { root, type File } from "./types";
export function FileLinks({
  center,
  files,
}: {
  center: string;
  files: File[];
}) {
  return (
    <ul className="learning-files">
      {files.map((f) => (
        <li key={f.id}>
          <a download={f.name} href={root(center) + "/files/" + f.id}>
            {f.name}
          </a>
          <small>
            {(f.size / 1024).toLocaleString("fa", { maximumFractionDigits: 0 })}{" "}
            کیلوبایت
          </small>
        </li>
      ))}
    </ul>
  );
}
export function Files({
  center,
  id,
  files,
  onChange,
  disabled = false,
  onBusyChange,
}: {
  center: string;
  id: string;
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [busy, B] = useState(false),
    [error, E] = useState("");
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  return (
    <div className="learning-upload">
      <label className="learning-file-trigger">
        انتخاب فایل برای بارگذاری
        <input
          type="file"
          aria-label="افزودن فایل"
          accept=".pdf,.png,.jpg,.jpeg,.txt,.docx,.xlsx"
          disabled={disabled || busy || files.length >= 5}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 10 * 1024 * 1024) {
              E("حداکثر حجم هر فایل ۱۰ مگابایت است.");
              return;
            }
            B(true);
            E("");
            try {
              const r = await fetch(
                root(center) + "/activities/" + id + "/files",
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/octet-stream",
                    "X-Filename": encodeURIComponent(file.name),
                  },
                  body: file,
                },
              );
              const d = await r.json();
              if (!r.ok) throw Error(d.message || "فایل بارگذاری نشد.");
              onChange([...files, d]);
            } catch (e) {
              E(e instanceof Error ? e.message : "بارگذاری انجام نشد.");
            } finally {
              B(false);
            }
          }}
        />
      </label>
      <small>
        PDF، تصویر PNG/JPEG، متن، Word یا Excel؛ حداکثر ۵ فایل، هر فایل ۱۰
        مگابایت.
      </small>
      {busy && <p role="status">در حال بارگذاری…</p>}
      {error && (
        <p className="learning-error" role="alert">
          {error}
        </p>
      )}
      <ul className="learning-files">
        {files.map((f) => (
          <li key={f.id}>
            <a href={root(center) + "/files/" + f.id}>{f.name}</a>
            <button
              type="button"
              disabled={disabled || busy}
              onClick={() => onChange(files.filter((x) => x.id !== f.id))}
            >
              برداشتن از این نسخه
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
