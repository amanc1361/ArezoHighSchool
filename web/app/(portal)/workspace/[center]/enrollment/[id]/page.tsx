import { EventDetail } from "../../../../../../features/enrollment/EventDetail";
import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { enrollmentData } from "../../../../../../features/enrollment/server";
import { ProfileAction } from "../../../../../../features/enrollment/ProfileAction";
import {
  PlacementAction,
  TransferAction,
  SelectionAction,
} from "../../../../../../features/enrollment/MembershipActions";
import { RecordActions } from "../../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../../features/deletion/DeleteButton";
import {
  date,
  type Profile,
  type Year,
  type Page,
  type Event,
} from "../../../../../../features/enrollment/types";
import "../enrollment.css";
const eventTitles: Record<string, string> = {
  profile: "ثبت یا اصلاح پروندهٔ سالانه",
  placement: "عضویت در کلاس",
  selection: "انتخاب واحد",
  transfer: "انتقال تاریخ‌دار کلاس",
};
export default async function StudentProfile({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ tab?: string; page?: string }>;
}) {
  const { center, id } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    p = await enrollmentData<Profile>(center, "/" + encodeURIComponent(id));
  if (!p || !w)
    return (
      <div className="planning-empty">
        <h2>پروندهٔ ثبت‌نام در دسترس نیست</h2>
        <p>مجوز دسترسی و موارد حذف‌شده را بررسی کنید.</p>
      </div>
    );
  const root = `/workspace/${encodeURIComponent(center)}/enrollment`,
    years = await enrollmentData<Page<Year>>(center, "/years?id=" + p.yearId),
    year = years?.items[0],
    manage = w.grants.includes("enrollment.manage") && !!year?.active,
    tab =
      q.tab === "units" ? "units" : q.tab === "history" ? "history" : "classes",
    history =
      tab === "history"
        ? await enrollmentData<Page<Event>>(
            center,
            "/" + id + "/history?page=" + (q.page || "1"),
          )
        : null;
  const href = (next: string, page = 1) =>
    root +
    "/" +
    id +
    "?" +
    new URLSearchParams({ tab: next, page: String(page) });
  return (
    <section className="planning-page">
      <PageHeader
        title="پروندهٔ آموزشی هنرجو"
        description={year?.title}
        back={{ href: root + "?year=" + p.yearId, label: "فهرست ثبت‌نام" }}
      />
      <div className="enrollment-profile-header">
        <div className="enrollment-avatar" aria-hidden>
          {p.name.charAt(0)}
        </div>
        <div>
          <span className="planning-eyebrow">
            ثبت‌نام سالانه · {year?.title}
          </span>
          <h2>{p.name}</h2>
          <p>
            <bdi>{p.username}</bdi> · {p.trackTitle} · {p.gradeTitle}
          </p>
          <small>
            {date(p.startsOn)} تا {date(p.endsOn)}
          </small>
        </div>
        {manage && year && (
          <ProfileAction center={center} year={year} initial={p} />
        )}
      </div>
      {p.note && (
        <div className="enrollment-note">
          <strong>یادداشت پرونده</strong>
          <p>{p.note}</p>
        </div>
      )}
      <nav className="planning-tabs" aria-label="بخش‌های پروندهٔ آموزشی">
        <Link
          href={href("classes")}
          aria-current={tab === "classes" ? "page" : undefined}
        >
          عضویت کلاس‌ها <span>{p.classes.length.toLocaleString("fa")}</span>
        </Link>
        <Link
          href={href("units")}
          aria-current={tab === "units" ? "page" : undefined}
        >
          انتخاب واحد <span>{p.units.length.toLocaleString("fa")}</span>
        </Link>
        <Link
          href={href("history")}
          aria-current={tab === "history" ? "page" : undefined}
        >
          تاریخچهٔ تغییرات
        </Link>
        {w.grants.some(
          (g) => g === "guardians.view" || g === "guardians.manage",
        ) && (
          <Link
            href={
              "/workspace/" +
              encodeURIComponent(center) +
              "/guardians?student=" +
              encodeURIComponent(p.username)
            }
          >
            اولیای هنرجو
          </Link>
        )}
      </nav>
      {tab === "classes" && (
        <>
          <div className="enrollment-section-heading">
            <div>
              <h2>عضویت‌های تاریخ‌دار</h2>
              <p>در هر تاریخ، هنرجو فقط عضو یک کلاس از این سال است.</p>
            </div>
            {manage && <PlacementAction center={center} profile={p} />}
          </div>
          {p.classes.length ? (
            <div className="enrollment-cards">
              {p.classes.map((m) => (
                <article className="enrollment-membership" key={m.id}>
                  <div>
                    <span className="planning-eyebrow">کلاس</span>
                    <h3>{m.title}</h3>
                    <p>
                      {date(m.startsOn)} تا {date(m.endsOn)}
                    </p>
                  </div>
                  <RecordActions>
                    {manage && (
                      <TransferAction
                        center={center}
                        profile={p}
                        membershipId={m.id}
                      />
                    )}
                    <DeleteButton
                      center={center}
                      resource="class-memberships"
                      recordKey={m.id}
                    />
                  </RecordActions>
                </article>
              ))}
            </div>
          ) : (
            <div className="planning-empty">
              <h3>هنرجو هنوز عضو کلاسی نشده است</h3>
              <p>کلاسِ هم‌رشته و هم‌پایه را با بازهٔ معتبر انتخاب کنید.</p>
            </div>
          )}
        </>
      )}
      {tab === "units" && (
        <>
          <div className="enrollment-section-heading">
            <div>
              <h2>درس‌های انتخاب‌شده</h2>
              <p>
                ظرفیت ارائه و عضویت کلاس در تاریخ‌های انتخاب‌شده بررسی می‌شوند.
              </p>
            </div>
            {manage && p.classes.length > 0 && (
              <SelectionAction center={center} profile={p} />
            )}
          </div>
          {p.units.length ? (
            <div className="enrollment-cards">
              {p.units.map((u) => (
                <article className="enrollment-membership" key={u.id}>
                  <div>
                    <span className="planning-eyebrow">ارائهٔ درس</span>
                    <h3>{u.title}</h3>
                    <p>
                      {p.classes.find((m) => m.id === u.membershipId)?.title} ·{" "}
                      {date(u.startsOn)} تا {date(u.endsOn)}
                    </p>
                  </div>
                  <RecordActions>
                    <DeleteButton
                      center={center}
                      resource="unit-selections"
                      recordKey={u.id}
                    />
                  </RecordActions>
                </article>
              ))}
            </div>
          ) : (
            <div className="planning-empty">
              <h3>هنوز درسی انتخاب نشده است</h3>
              <p>
                {p.classes.length
                  ? "از ارائه‌های کلاس هنرجو، درس موردنظر را انتخاب کنید."
                  : "ابتدا عضویت در کلاس را ثبت کنید."}
              </p>
            </div>
          )}
        </>
      )}
      {tab === "history" && (
        <>
          <ol className="enrollment-history">
            {history?.items.map((ev) => (
              <li key={ev.id}>
                <span className="enrollment-history-dot" aria-hidden />
                <div>
                  <strong>
                    {eventTitles[ev.action] ||
                      (ev.action.startsWith("restore:")
                        ? "بازیابی رکورد آموزشی"
                        : "حذف رکورد آموزشی")}
                  </strong>
                  <EventDetail event={ev} />
                  <p>{ev.actor}</p>
                  <time dateTime={ev.createdAt}>
                    {new Date(ev.createdAt).toLocaleString("fa-IR", {
                      timeZone: "Asia/Tehran",
                    })}
                  </time>
                </div>
              </li>
            ))}
          </ol>
          {!history?.items.length && (
            <div className="planning-empty">تغییری ثبت نشده است.</div>
          )}
          <nav className="instructor-pagination" aria-label="صفحه‌بندی تاریخچه">
            <span>
              {history && history.page > 1 && (
                <Link href={href("history", history.page - 1)}>قبلی</Link>
              )}
            </span>
            <span>{(history?.total || 0).toLocaleString("fa")} تغییر</span>
            <span>
              {history && history.page * 20 < history.total && (
                <Link href={href("history", history.page + 1)}>بعدی</Link>
              )}
            </span>
          </nav>
        </>
      )}
    </section>
  );
}
