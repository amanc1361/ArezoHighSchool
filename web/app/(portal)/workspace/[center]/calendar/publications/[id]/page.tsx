import styles from "../../../../../../../features/publications/published-detail.module.css";
import { PageLinks } from "../../../../../../../components/navigation/PageLinks";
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
    <section className={`planning-page weekly-page ${styles.page}`}>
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
      <section className={styles.overview} aria-label="خلاصهٔ نسخهٔ منتشرشده">
        <span className="weekly-badge">
          {v.status === "published" ? "منتشرشده" : "جلسات آینده لغو شده‌اند"}
        </span>
        <dl className={styles.facts}>
          <div>
            <dt>کل جلسات نسخه</dt>
            <dd>{v.sessions.toLocaleString("fa")}</dd>
          </div>
          <div>
            <dt>جلسات لغوشده</dt>
            <dd>{v.cancelled.toLocaleString("fa")}</dd>
          </div>
        </dl>
        <Link
          className={styles.printAction}
          href={root + "publications/" + id + "/print"}
        >
          چاپ برنامهٔ کلاس، دبیر، دانش‌آموز یا مدرسه <span aria-hidden="true">←</span>
        </Link>
        <p className={styles.note}>
          انتشار در{" "}
          {new Date(v.publishedAt).toLocaleString("fa-IR", { timeZone: v.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}{" "}
          · این نسخه از تغییرهای بعدی طرح جداست.
        </p>
      </section>
      <div className={styles.sectionHeading}>
        <h2>جلسات این نسخه</h2>
        <span>
          {data.sessions.items.length.toLocaleString("fa")} جلسه در این صفحه ·{" "}
          {data.sessions.total.toLocaleString("fa")} جلسه در کل
        </span>
      </div>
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
      <PageLinks
        page={data.sessions?.page || 1}
        total={data.sessions?.total || 0}
        size={data.sessions?.pageSize || 20}
        label="صفحه‌بندی جلسات منتشرشده"
        href={(page) => root + "publications/" + id + "?page=" + page}
      />
      {v.status === "published" &&
        w.grants.includes("calendar.publications.withdraw") && (
          <details className={styles.disclosure}>
            <summary>لغو جلسات آیندهٔ این نسخه</summary>
            <Withdraw
              key={v.revision}
              center={center}
              id={id}
              revision={v.revision}
            />
          </details>
        )}
      <details className={styles.disclosure}>
        <summary>سابقهٔ انتشار و لغو</summary>
        <section className="publication-history">
          <h2>سابقهٔ انتشار و لغو</h2>
          {data.events.map((event) => (
            <article key={event.id}>
              <strong>
                {event.action === "publish" ? "انتشار قطعی" : "لغو جلسات آینده"}{" "}
                · {event.actor}
              </strong>
              <p>{event.reason}</p>
              <time>
                {new Date(event.createdAt).toLocaleString("fa-IR", { timeZone: v.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
              </time>
            </article>
          ))}
        </section>
      </details>
    </section>
  );
}
