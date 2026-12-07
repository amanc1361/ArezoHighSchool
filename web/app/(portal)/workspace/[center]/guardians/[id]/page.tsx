import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { LinkAction } from "../../../../../../features/guardians/LinkAction";
import { ScopeBadges } from "../../../../../../features/guardians/ScopeBadges";
import { guardianData } from "../../../../../../features/guardians/server";
import {
  date,
  statuses,
  type Link as GuardianLink,
  type Settings,
  type Page,
  type Event,
} from "../../../../../../features/guardians/types";
import "../guardians.css";
export default async function GuardianDetail({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { center, id } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    link = await guardianData<GuardianLink>(
      center,
      "/links/" + encodeURIComponent(id),
    ),
    root = `/workspace/${encodeURIComponent(center)}/guardians`;
  if (!w || !link)
    return (
      <div className="planning-empty">
        <h2>ارتباط در دسترس نیست</h2>
        <p>مجوز دسترسی و موارد حذف‌شده را بررسی کنید.</p>
        <Link href={root}>فهرست ارتباط‌ها</Link>
      </div>
    );
  const settings = await guardianData<Settings>(center, "/context"),
    history = await guardianData<Page<Event>>(
      center,
      "/links/" + id + "/history?page=" + (q.page || "1"),
    ),
    href = (page: number) => root + "/" + id + "?page=" + page;
  return (
    <section className="planning-page">
      <PageHeader
        title="ارتباط ولی و هنرجو"
        description="محدودهٔ دسترسی و سابقهٔ تغییرات همین ارتباط"
        back={{
          href: root + "?student=" + encodeURIComponent(link.student),
          label: "ارتباط‌های این هنرجو",
        }}
      />
      <div className="guardian-detail-heading">
        <div className="guardian-person-pair">
          <div>
            <small>هنرجو</small>
            <strong>{link.studentName}</strong>
            <bdi>{link.student}</bdi>
          </div>
          <span aria-hidden className="guardian-connection">
            ↔
          </span>
          <div>
            <small>{link.kindTitle}</small>
            <strong>{link.guardianName}</strong>
            <bdi>{link.guardian}</bdi>
          </div>
        </div>
        {w.grants.includes("guardians.manage") && settings && (
          <LinkAction center={center} settings={settings} initial={link} />
        )}
      </div>
      <div className="guardian-summary">
        <div>
          <small>وضعیت فعلی</small>
          <strong
            className={
              "guardian-status " + (link.status === "active" ? "enabled" : "")
            }
          >
            {statuses[link.status]}
          </strong>
        </div>
        <div>
          <small>بازهٔ دسترسی و سوابق</small>
          <strong>
            {date(link.startsOn)} تا {date(link.endsOn)}
          </strong>
        </div>
        <div>
          <small>بخش‌های مجاز</small>
          <ScopeBadges scopes={link.scopes} />
        </div>
      </div>
      <div className="guardian-explanation">
        این ارتباط اجازهٔ ورود به مدیریت، مشاهدهٔ یادداشت خصوصی پرونده یا دسترسی
        به اطلاعات دیگر هنرجویان را نمی‌دهد. با غیرفعال‌کردن یا حذف ارتباط،
        درخواست‌های بعدی همین ولی دوباره بررسی و در صورت لزوم رد می‌شوند.
      </div>
      <div className="guardian-section-heading">
        <h2>تاریخچهٔ ارتباط</h2>
        <span>{(history?.total || 0).toLocaleString("fa")} تغییر ثبت‌شده</span>
      </div>
      <ol className="guardian-history">
        {history?.items.map((event) => (
          <li key={event.id}>
            <span className="guardian-history-dot" aria-hidden />
            <div>
              <strong>
                {event.action === "delete"
                  ? "حذف ارتباط"
                  : event.action === "restore"
                    ? "بازیابی ارتباط به‌صورت غیرفعال"
                    : !event.before
                      ? "ثبت ارتباط"
                      : event.before.active && !event.after?.active
                        ? "غیرفعال‌کردن ارتباط"
                        : "اصلاح ارتباط و محدودهٔ دسترسی"}
              </strong>
              {event.reason && (
                <p className="guardian-event-reason">{event.reason}</p>
              )}
              {event.before && event.after && (
                <div className="guardian-event-diff">
                  <div>
                    <small>پیش از تغییر</small>
                    <p>
                      {event.before.active ? "فعال" : "غیرفعال"} ·{" "}
                      {date(event.before.startsOn)} تا{" "}
                      {date(event.before.endsOn)}
                    </p>
                    <ScopeBadges scopes={event.before.scopes} />
                  </div>
                  <div>
                    <small>پس از تغییر</small>
                    <p>
                      {event.after.active ? "فعال" : "غیرفعال"} ·{" "}
                      {date(event.after.startsOn)} تا {date(event.after.endsOn)}
                    </p>
                    <ScopeBadges scopes={event.after.scopes} />
                  </div>
                </div>
              )}
              <small>
                {event.actor} ·{" "}
                <time dateTime={event.createdAt}>
                  {new Date(event.createdAt).toLocaleString("fa-IR", {
                    timeZone: settings?.timezone || "UTC",
                  })}
                </time>
              </small>
            </div>
          </li>
        ))}
      </ol>
      <nav className="instructor-pagination" aria-label="صفحه‌بندی تاریخچهٔ ولی">
        <span>
          {history && history.page > 1 && (
            <Link href={href(history.page - 1)}>قبلی</Link>
          )}
        </span>
        <span>{history?.page.toLocaleString("fa") || "۱"}</span>
        <span>
          {history && history.page * 20 < history.total && (
            <Link href={href(history.page + 1)}>بعدی</Link>
          )}
        </span>
      </nav>
    </section>
  );
}
