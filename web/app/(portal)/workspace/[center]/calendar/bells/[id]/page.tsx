import { PageLinks } from "../../../../../../../components/navigation/PageLinks";
import Link from "next/link";
import { notFound } from "next/navigation";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { BellEditor } from "../../../../../../../features/timetable/Editor";
import { bellData } from "../../../../../../../features/timetable/server";
import {
  clock,
  weekdays,
  type BellRecord,
  type BellChoice,
  type BellEvent,
  type Page,
} from "../../../../../../../features/timetable/types";
import "../bells.css";
export default async function Detail({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { center, id } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w?.grants.some(
      (g) => g === "calendar.bells.view" || g === "calendar.bells.manage",
    )
  )
    return <p>اختیار مشاهدهٔ ساعت‌بندی را ندارید.</p>;
  const record = await bellData<BellRecord>(
    center,
    "/" + encodeURIComponent(id),
  );
  if (!record) notFound();
  const [yearPage, history] = await Promise.all([
      bellData<Page<BellChoice>>(center, "/years?yearId=" + record.yearId),
      bellData<Page<BellEvent>>(
        center,
        "/" + id + "/history?page=" + encodeURIComponent(q.page || "1"),
      ),
    ]),
    year = yearPage?.items[0];
  if (!year) notFound();
  const root = "/workspace/" + center + "/calendar/bells";
  return (
    <section className="planning-page bell-page">
      <Link className="bell-back" href={root + "?year=" + year.id}>
        ← فهرست ساعت‌بندی‌ها
      </Link>
      <PageHeader
        title={record.title}
        description={
          "ساعت‌بندی " +
          year.title +
          " · نسخهٔ " +
          record.revision.toLocaleString("fa")
        }
      />
      <BellEditor
        key={record.id + ":" + record.revision}
        center={center}
        year={year}
        initial={record}
        periodTitle={record.periodTitle}
        canEdit={w.grants.includes("calendar.bells.manage")}
      />
      <section className="bell-history">
        <h2>تاریخچهٔ تغییرات</h2>
        {history?.items.map((event) => (
          <details key={event.id}>
            <summary>
              <strong>{event.actor}</strong>
              <span>
                {event.action === "save"
                  ? event.reason
                  : event.action === "restore"
                    ? "بازیابی"
                    : "حذف"}
              </span>
              <time>
                {new Date(event.createdAt).toLocaleString("fa-IR", { timeZone: year.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
              </time>
            </summary>
            {event.after && (
              <>
                <p>
                  {event.before
                    ? "نسخهٔ " +
                      event.before.revision.toLocaleString("fa") +
                      " ← "
                    : ""}
                  نسخهٔ {event.after.revision.toLocaleString("fa")} ·{" "}
                  {event.after.title}
                </p>
                <div className="bell-history-snapshots">
                  {[
                    { label: "پیش از تغییر", value: event.before },
                    { label: "پس از تغییر", value: event.after },
                  ].map((s) => (
                    <div key={s.label}>
                      <h3>{s.label}</h3>
                      {s.value ? (
                        <>
                          <p>
                            {s.value.title} ·{" "}
                            {s.value.active ? "فعال" : "غیرفعال"}
                          </p>
                          {s.value.shifts.map((sh) => (
                            <div key={sh.id}>
                              <strong>{sh.title}</strong>
                              {weekdays.map((d) => {
                                const slots = s
                                  .value!.slots.filter(
                                    (x) =>
                                      x.shiftId === sh.id && x.weekday === d.id,
                                  )
                                  .sort(
                                    (a, b) => a.startMinute - b.startMinute,
                                  );
                                return slots.length ? (
                                  <p key={d.id}>
                                    {d.title}:{" "}
                                    {slots
                                      .map(
                                        (x) =>
                                          x.title +
                                          " (" +
                                          clock(x.startMinute) +
                                          "–" +
                                          clock(x.endMinute) +
                                          ")",
                                      )
                                      .join("، ")}
                                  </p>
                                ) : null;
                              })}
                            </div>
                          ))}
                        </>
                      ) : (
                        <p>ایجاد اولیه</p>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </details>
        ))}
        {history && (
          <PageLinks
            page={history?.page || 1}
            total={history?.total || 0}
            size={history?.pageSize || 20}
            label="صفحه‌بندی تاریخچه"
            href={(page) => root + "/" + id + "?page=" + page}
          />
        )}
      </section>
    </section>
  );
}
