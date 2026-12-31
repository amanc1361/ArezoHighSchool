"use client";
import { Pagination } from "../../components/navigation/Pagination";

import { useState } from "react";
import { type Event, type Page, date, duration, scopes } from "./types";
export function History({
  center,
  id,
  timezone,
}: {
  center: string;
  id: string;
  timezone: string;
}) {
  const [data, D] = useState<Page<Event> | null>(null),
    [error, E] = useState(""),
    [busy, B] = useState(false),
    [open, O] = useState(false);
  async function load(page: number) {
    B(true);
    E("");
    try {
      const r = await fetch(
        "/api/centers/" +
          encodeURIComponent(center) +
          "/calendar/blackouts/" +
          id +
          "/history?page=" +
          page,
        { cache: "no-store" },
      );
      if (!r.ok) throw Error((await r.json()).message);
      D(await r.json());
    } catch (e) {
      E(e instanceof Error ? e.message : "تاریخچه دریافت نشد.");
    } finally {
      B(false);
    }
  }
  return (
    <div className="calendar-history">
      <button
        className="calendar-history-trigger"
        type="button"
        aria-expanded={open}
        onClick={() => {
          O(!open);
          if (!open) load(1);
        }}
      >
        تاریخچهٔ تغییرات <span aria-hidden>{open ? "⌃" : "⌄"}</span>
      </button>
      {open && (
        <div className="calendar-history-content">
          {busy && <p role="status">در حال دریافت تاریخچه…</p>}
          {error && (
            <div role="alert">
              <p>{error}</p>
              <button type="button" onClick={() => load(data?.page || 1)}>
                تلاش دوباره
              </button>
            </div>
          )}
          <ol>
            {data?.items.map((event) => (
              <li key={event.id}>
                <strong>
                  {event.action === "delete"
                    ? "حذف مسدودی"
                    : event.action === "restore"
                      ? "بازیابی به‌صورت غیرفعال"
                      : event.before
                        ? "ویرایش مسدودی"
                        : "ثبت مسدودی"}
                </strong>
                <p>{event.reason}</p>
                {event.after && (
                  <div className="calendar-history-diff">
                    {[
                      ["پیش از تغییر", event.before],
                      ["پس از تغییر", event.after],
                    ].map(([label, state]) =>
                      typeof state !== "string" && state ? (
                        <div key={label as string}>
                          <small>{label as string}</small>
                          <p>
                            {state.title} · {state.active ? "فعال" : "غیرفعال"}
                          </p>
                          <p>
                            {scopes[state.scope]} · {state.resourceTitle}
                          </p>
                          <p>
                            {date(state.startsOn)} تا {date(state.endsOn)} ·{" "}
                            <bdi>{duration(state)}</bdi>
                          </p>
                        </div>
                      ) : null,
                    )}
                  </div>
                )}
                <small>
                  {event.actor} ·{" "}
                  {new Date(event.createdAt).toLocaleString("fa-IR", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
                </small>
              </li>
            ))}
          </ol>
          {data && (
            <Pagination
              page={data.page}
              total={data.total}
              size={20}
              onChange={(page) => load(page)}
              disabled={busy}
              label="صفحه‌بندی تاریخچه"
            />
          )}
        </div>
      )}
    </div>
  );
}
