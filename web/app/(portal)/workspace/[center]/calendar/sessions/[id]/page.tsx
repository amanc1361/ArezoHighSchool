import Link from "next/link";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { sessionData } from "../../../../../../../features/sessions/server";
import { SessionEditor } from "../../../../../../../features/sessions/Editor";
import {
  date,
  clock,
  type Choice,
  type Page,
  type Detail,
  type Event,
} from "../../../../../../../features/sessions/types";
import "../sessions.css";
export default async function SessionDetail({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { center, id } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    value = await sessionData<Detail>(center, "/" + encodeURIComponent(id)),
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/sessions";
  if (!w || !value)
    return (
      <div className="planning-empty">
        <h2>پیش‌نویس در دسترس نیست</h2>
        <Link href={root}>فهرست جلسات</Link>
      </div>
    );
  const years = await sessionData<Page<Choice>>(
      center,
      "/options?" +
        new URLSearchParams({ kind: "years", yearId: value.draft.yearId }),
    ),
    year = years?.items[0],
    events = await sessionData<Page<Event>>(
      center,
      "/" + id + "/history?page=" + (q.page || "1"),
    );
  if (!year) return <p>سال این پیش‌نویس در دسترس نیست.</p>;
  return (
    <section className="planning-page">
      <PageHeader
        title="پروندهٔ پیش‌نویس جلسه"
        description="بازبینی زندهٔ محدودیت‌ها و ثبت تغییرات"
        back={{ href: root + "?year=" + year.id, label: "فهرست جلسات" }}
      />
      <SessionEditor
        key={value.draft.id + ":" + value.draft.revision}
        center={center}
        year={year}
        initial={value}
        canManage={w.grants.includes("calendar.drafts.manage")}
      />
      <section className="session-history">
        <h2>تاریخچهٔ پیش‌نویس</h2>
        <ol>
          {events?.items.map((event) => (
            <li key={event.id}>
              <strong>
                {event.action === "delete"
                  ? "حذف پیش‌نویس"
                  : event.action === "restore"
                    ? "بازیابی پیش‌نویس به‌صورت کنارگذاشته‌شده"
                    : event.before
                      ? "اصلاح پیش‌نویس"
                      : "ثبت پیش‌نویس"}
              </strong>
              <p>{event.reason}</p>
              {event.after && (
                <div className="session-history-diff">
                  {[
                    ["پیش از تغییر", event.before],
                    ["پس از تغییر", event.after],
                  ].map(([label, state]) =>
                    typeof state !== "string" && state ? (
                      <div key={label as string}>
                        <small>{label as string}</small>
                        <p>
                          {state.offeringTitle} · {state.spaceTitle}
                        </p>
                        <p>
                          {date(state.date)} ·{" "}
                          <bdi>
                            {clock(state.startMinute)} –{" "}
                            {clock(state.endMinute)}
                          </bdi>
                        </p>
                        <p>
                          {state.instructors.map((t) => t.title).join("، ")}
                        </p>
                        <small>
                          {state.enabled
                            ? "در بررسی لحاظ می‌شود"
                            : "کنار گذاشته شده"}
                        </small>
                      </div>
                    ) : null,
                  )}
                </div>
              )}
              <small>
                {event.actor} ·{" "}
                {new Date(event.createdAt).toLocaleString("fa-IR", {
                  timeZone: year.timezone,
                })}
              </small>
            </li>
          ))}
        </ol>
        {events && events.total > 20 && (
          <nav
            className="instructor-pagination"
            aria-label="صفحه‌بندی تاریخچهٔ جلسه"
          >
            <span>
              {events.page > 1 && (
                <Link href={root + "/" + id + "?page=" + (events.page - 1)}>
                  قبلی
                </Link>
              )}
            </span>
            <span>{events.page.toLocaleString("fa")}</span>
            <span>
              {events.page * 20 < events.total && (
                <Link href={root + "/" + id + "?page=" + (events.page + 1)}>
                  بعدی
                </Link>
              )}
            </span>
          </nav>
        )}
      </section>
    </section>
  );
}
