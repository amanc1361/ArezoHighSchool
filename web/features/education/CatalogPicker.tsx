"use client";
import { useEffect, useState } from "react";
import type { Catalog, Kind, Page } from "./types";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
export function CatalogPicker({
  center,
  kind,
  label,
  value,
  onChange,
  parentId,
  disabled = false,
}: {
  center: string;
  kind: Kind;
  label: string;
  value: string;
  onChange: (entry: Catalog) => void;
  parentId?: string;
  disabled?: boolean;
}) {
  const [selected, S] = useState<Catalog | null>(null),
    [failed, F] = useState(false),
    root = "/api/centers/" + encodeURIComponent(center) + "/education/catalog";
  useEffect(() => {
    S(null);
    F(false);
    if (!value) return;
    const abort = new AbortController();
    fetch(root + "?" + new URLSearchParams({ kind, id: value }), {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json() as Promise<Page<Catalog>>;
      })
      .then((data) => {
        S(data.items[0] ?? null);
        F(!data.items.length);
      })
      .catch(() => {
        if (!abort.signal.aborted) F(true);
      });
    return () => abort.abort();
  }, [root, kind, value]);
  return (
    <AsyncRecordPicker<Catalog>
      endpoint={
        root +
        "?" +
        new URLSearchParams({ kind, ...(parentId ? { parentId } : {}) })
      }
      label={label}
      value={value}
      selectedTitle={
        selected
          ? selected.title + (selected.active ? "" : " · غیرفعال")
          : value
            ? failed
              ? "گزینهٔ قبلی در دسترس نیست"
              : "در حال دریافت…"
            : undefined
      }
      disabled={disabled}
      onChange={(entry) => {
        S(entry);
        onChange(entry);
      }}
    />
  );
}
