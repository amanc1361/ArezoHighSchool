import plannerStyles from "../../../../../../../features/weekly/editor-layout.module.css";
import { PageLinks } from "../../../../../../../components/navigation/PageLinks";
import { Versions } from "../../../../../../../features/publications/Versions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { HistorySnapshot } from "../../../../../../../features/weekly/HistorySnapshot";
import { WeeklyEditor } from "../../../../../../../features/weekly/Editor";
import { weeklyData } from "../../../../../../../features/weekly/server";
import {
  type Detail,
  type Choice,
  type Event,
  type Page,
} from "../../../../../../../features/weekly/types";
import "../weekly.css";
import "../../publications/publications.css";
export default async function DetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ page?: string; publicationsPage?: string }>;
}) {
  const { center, id } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w?.grants.some(
      (g) => g === "calendar.weekly.view" || g === "calendar.weekly.manage",
    )
  )
    return <p>اختیار مشاهدهٔ جدول هفتگی را ندارید.</p>;
  const detail = await weeklyData<Detail>(center, "/" + encodeURIComponent(id));
  if (!detail) notFound();
  const [yearPage, history] = await Promise.all([
      weeklyData<Page<Choice>>(center, "/years?yearId=" + detail.record.yearId),
      weeklyData<Page<Event>>(
        center,
        "/" + id + "/history?page=" + encodeURIComponent(q.page || "1"),
      ),
    ]),
    year = yearPage?.items[0];
  if (!year) notFound();
  const root = "/workspace/" + center + "/calendar/weekly";
  return (
    <section
      className={`planning-page weekly-page ${plannerStyles.detailPage}`}
    >
      <Link className="weekly-back" href={root + "?year=" + year.id}>
        ← فهرست طرح‌های هفتگی
      </Link>
      <PageHeader
        title={detail.record.title}
        description={
          year.title +
          " · نسخهٔ " +
          detail.record.revision.toLocaleString("fa") +
          " · طرح هفتگی"
        }
      />
      <WeeklyEditor
        key={id + ":" + detail.record.revision}
        center={center}
        year={year}
        initial={detail}
        canEdit={w.grants.includes("calendar.weekly.manage")}
        canPublish={w.grants.includes("calendar.publications.publish")}
      />
      {w.grants.some((g) =>
        [
          "calendar.publications.view",
          "calendar.publications.publish",
          "calendar.publications.withdraw",
        ].includes(g),
      ) && (
        <details
          className={plannerStyles.archive}
          open={q.publicationsPage ? true : undefined}
        >
          <summary>نسخه‌های منتشرشده</summary>
          <Versions center={center} planId={id} page={q.publicationsPage} />
        </details>
      )}
      <details
        className={plannerStyles.archive}
        open={q.page ? true : undefined}
      >
        <summary>تاریخچهٔ تغییرات طرح</summary>
        <section className="weekly-history">
          <h2>تاریخچهٔ تغییرات طرح</h2>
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
                <time>{new Date(event.createdAt).toLocaleString("fa-IR")}</time>
              </summary>
              <div className="weekly-history-states">
                {[
                  { label: "پیش از تغییر", value: event.before },
                  { label: "پس از تغییر", value: event.after },
                ].map((s) => (
                  <div key={s.label}>
                    <h3>{s.label}</h3>
                    {s.value ? (
                      <>
                        <p>
                          {s.value.title} · نسخهٔ{" "}
                          {s.value.revision.toLocaleString("fa")}
                        </p>
                        <p>
                          {s.value.classIds.length.toLocaleString("fa")} کلاس ·{" "}
                          {s.value.entries.length.toLocaleString("fa")} جلسه ·
                          ساعت‌بندی نسخهٔ{" "}
                          {s.value.pattern.revision.toLocaleString("fa")}
                        </p>
                        <details>
                          <summary>جزئیات ثبت‌شدهٔ نسخه</summary>
                          <HistorySnapshot
                            value={s.value}
                            choices={[
                              ...detail.classes,
                              ...detail.offerings,
                              ...detail.instructors,
                              ...detail.spaces,
                            ]}
                          />
                        </details>
                      </>
                    ) : (
                      <p>
                        {event.action === "save"
                          ? "ایجاد اولیه"
                          : "رویداد حذف/بازیابی"}
                      </p>
                    )}
                  </div>
                ))}
              </div>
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
      </details>
    </section>
  );
}
