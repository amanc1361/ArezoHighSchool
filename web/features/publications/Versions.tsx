import Link from "next/link";
import { publicationData } from "./server";
import { date, type Publication, type Page } from "./types";
export async function Versions({
  center,
  planId,
  page = "1",
}: {
  center: string;
  planId: string;
  page?: string;
}) {
  const data = await publicationData<Page<Publication>>(
    center,
    "?" + new URLSearchParams({ planId, page }),
  );
  if (!data) return null;
  const root = "/workspace/" + encodeURIComponent(center) + "/calendar/";
  return (
    <section className="publication-versions">
      <h2>نسخه‌های منتشرشدهٔ این طرح</h2>
      {data.items.length ? (
        <div className="publication-version-cards">
          {data.items.map((v) => (
            <article key={v.id}>
              <header>
                <span className="weekly-badge">
                  {v.status === "published" ? "منتشرشده" : "آینده لغوشده"}
                </span>
                <small>از نسخهٔ طرح {v.planRevision.toLocaleString("fa")}</small>
              </header>
              <h3>{v.title}</h3>
              <p>
                {date(v.startsOn)} تا {date(v.endsOn)}
              </p>
              <p>
                {v.sessions.toLocaleString("fa")} جلسه ·{" "}
                {v.cancelled.toLocaleString("fa")} لغوشده
              </p>
              <Link
                className="button secondary"
                href={root + "publications/" + v.id}
              >
                مشاهدهٔ نسخه و جلسات
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <p>هنوز نسخه‌ای از این طرح منتشر نشده است.</p>
      )}
      <nav
        className="weekly-pagination"
        aria-label="صفحه‌بندی نسخه‌های منتشرشده"
      >
        {data.page > 1 ? (
          <Link
            href={
              root + "weekly/" + planId + "?publicationsPage=" + (data.page - 1)
            }
          >
            نسخه‌های قبلی
          </Link>
        ) : (
          <span>نسخه‌های قبلی</span>
        )}
        <span>صفحهٔ {data.page.toLocaleString("fa")}</span>
        {data.page * data.pageSize < data.total ? (
          <Link
            href={
              root + "weekly/" + planId + "?publicationsPage=" + (data.page + 1)
            }
          >
            نسخه‌های بعدی
          </Link>
        ) : (
          <span>نسخه‌های بعدی</span>
        )}
      </nav>
    </section>
  );
}
