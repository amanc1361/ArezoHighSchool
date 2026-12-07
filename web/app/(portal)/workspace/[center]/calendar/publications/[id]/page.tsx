import Link from "next/link";
import { notFound } from "next/navigation";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { publicationData } from "../../../../../../../features/publications/server";
import { SessionCards } from "../../../../../../../features/publications/SessionCards";
import { Withdraw } from "../../../../../../../features/publications/Withdraw";
import {
  date,
  type PublicationDetail,
} from "../../../../../../../features/publications/types";
import "../../weekly/weekly.css";
import "../publications.css";
export default async function PublishedPage({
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
    !w?.grants.some((g) =>
      [
        "calendar.publications.view",
        "calendar.publications.publish",
        "calendar.publications.withdraw",
        "calendar.changes.view",
        "calendar.changes.manage",
      ].includes(g),
    )
  )
    return <p>اختیار مشاهدهٔ نسخه‌های منتشرشده را ندارید.</p>;
  const data = await publicationData<PublicationDetail>(
    center,
    "/" + encodeURIComponent(id) + "?page=" + encodeURIComponent(q.page || "1"),
  );
  if (!data) notFound();
  const v = data.publication,
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/";
  return (
    <section className="planning-page weekly-page">
      <Link className="weekly-back" href={root + "weekly/" + v.planId}>
        ← بازگشت به طرح هفتگی
      </Link>
      <PageHeader
        title={v.title}
        description={
          "نسخهٔ منتشرشده از طرح " +
          v.planRevision.toLocaleString("fa") +
          " · " +
          date(v.startsOn) +
          " تا " +
          date(v.endsOn)
        }
      />
      <section className="publication-overview">
        <span className="weekly-badge">
          {v.status === "published" ? "منتشرشده" : "جلسات آینده لغو شده‌اند"}
        </span>
        <p>
          {v.sessions.toLocaleString("fa")} جلسه ·{" "}
          {v.cancelled.toLocaleString("fa")} جلسه لغوشده
        </p>
        <p>
          انتشار در{" "}
          {new Date(v.publishedAt).toLocaleString("fa-IR", {
            timeZone: v.timezone,
          })}
          . این نسخه از تغییرهای بعدی طرح جداست.
        </p>
      </section>
      <Link
        className="weekly-back"
        href={root + "publications/" + id + "/print"}
      >
        چاپ برنامهٔ کلاس، دبیر یا مدرسه ←
      </Link>
      <SessionCards
        items={data.sessions.items}
        changesRoot={
          w.grants.some(
            (g) =>
              g === "calendar.changes.view" || g === "calendar.changes.manage",
          )
            ? root + "changes/"
            : undefined
        }
      />
      <nav className="weekly-pagination" aria-label="صفحه‌بندی جلسات منتشرشده">
        {data.sessions.page > 1 ? (
          <Link
            href={
              root + "publications/" + id + "?page=" + (data.sessions.page - 1)
            }
          >
            قبلی
          </Link>
        ) : (
          <span>قبلی</span>
        )}
        <span>
          صفحهٔ {data.sessions.page.toLocaleString("fa")} از{" "}
          {Math.max(
            1,
            Math.ceil(data.sessions.total / data.sessions.pageSize),
          ).toLocaleString("fa")}
        </span>
        {data.sessions.page * data.sessions.pageSize < data.sessions.total ? (
          <Link
            href={
              root + "publications/" + id + "?page=" + (data.sessions.page + 1)
            }
          >
            بعدی
          </Link>
        ) : (
          <span>بعدی</span>
        )}
      </nav>
      {v.status === "published" &&
        w.grants.includes("calendar.publications.withdraw") && (
          <Withdraw
            key={v.revision}
            center={center}
            id={id}
            revision={v.revision}
          />
        )}
      <section className="publication-history">
        <h2>سابقهٔ انتشار و لغو</h2>
        {data.events.map((event) => (
          <article key={event.id}>
            <strong>
              {event.action === "publish" ? "انتشار قطعی" : "لغو جلسات آینده"} ·{" "}
              {event.actor}
            </strong>
            <p>{event.reason}</p>
            <time>
              {new Date(event.createdAt).toLocaleString("fa-IR", {
                timeZone: v.timezone,
              })}
            </time>
          </article>
        ))}
      </section>
    </section>
  );
}
