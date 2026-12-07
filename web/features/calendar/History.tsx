"use client";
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
                  {new Date(event.createdAt).toLocaleString("fa-IR", {
                    timeZone: timezone,
                  })}
                </small>
              </li>
            ))}
          </ol>
          {data && data.total > 20 && (
            <nav aria-label="صفحه‌بندی تاریخچه">
              <button
                type="button"
                disabled={busy || data.page === 1}
                onClick={() => load(data.page - 1)}
              >
                قبلی
              </button>
              <span>{data.page.toLocaleString("fa")}</span>
              <button
                type="button"
                disabled={busy || data.page * 20 >= data.total}
                onClick={() => load(data.page + 1)}
              >
                بعدی
              </button>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
