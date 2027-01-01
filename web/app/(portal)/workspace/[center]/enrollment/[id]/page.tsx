import { RecordList } from "../../../../../../features/workspace/RecordList";
import { RecordRow } from "../../../../../../features/workspace/RecordRow";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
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
    tab =
      q.tab === "units" ? "units" : q.tab === "history" ? "history" : "classes",
    [years, history] = await Promise.all([
      enrollmentData<Page<Year>>(center, "/years?id=" + p.yearId),
      tab === "history"
        ? enrollmentData<Page<Event>>(
            center,
            "/" + id + "/history?page=" + (q.page || "1"),
          )
        : Promise.resolve(null),
    ]),
    year = years?.items[0],
    manage = w.grants.includes("enrollment.manage") && !!year?.active,
    canDelete = w.grants.includes("enrollment.delete");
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
      {tab === "classes" && <RecordList layout={manage || canDelete ? "details" : "metadata"} title="عضویت‌های تاریخ‌دار" total={p.classes.length}
        columns={["کلاس", "بازهٔ عضویت", "نوع سابقه", "عملیات"]}
        toolbar={<div className="record-directory-controls"><p>در هر تاریخ، هنرجو فقط عضو یک کلاس از این سال است.</p>{manage && <PlacementAction center={center} profile={p} />}</div>}
        items={p.classes.map((m) => ({ id: m.id, searchText: m.title,
          content: <RecordRow title={m.title}
            details={[{ label: "از", value: date(m.startsOn) }, { label: "تا", value: date(m.endsOn) }]}
            actions={manage || canDelete ? <RecordActions>{manage && <TransferAction center={center} profile={p} membershipId={m.id} />}<DeleteButton center={center} resource="class-memberships" recordKey={m.id} recordTitle={m.title} /></RecordActions> : undefined}
          />
        }))}
        emptyTitle="هنرجو هنوز عضو کلاسی نشده است"
        emptyDescription="کلاسِ هم‌رشته و هم‌پایه را با بازهٔ معتبر انتخاب کنید."
      />}
      {tab === "units" && <RecordList layout={canDelete ? "details" : "metadata"} title="درس‌های انتخاب‌شده" total={p.units.length}
        columns={["درس و کلاس", "بازهٔ انتخاب واحد", "نوع سابقه", "عملیات"]}
        toolbar={<div className="record-directory-controls"><p>ظرفیت ارائه و عضویت کلاس در تاریخ‌های انتخاب‌شده بررسی می‌شوند.</p>{manage && p.classes.length > 0 && <SelectionAction center={center} profile={p} />}</div>}
        items={p.units.map((u) => ({ id: u.id, searchText: u.title,
          content: <RecordRow title={u.title} description={p.classes.find((m) => m.id === u.membershipId)?.title}
            details={[{ label: "از", value: date(u.startsOn) }, { label: "تا", value: date(u.endsOn) }]}
            actions={canDelete ? <RecordActions><DeleteButton center={center} resource="unit-selections" recordKey={u.id} recordTitle={u.title} /></RecordActions> : undefined}
          />
        }))}
        emptyTitle="هنوز درسی برای این هنرجو انتخاب نشده است"
        emptyDescription={p.classes.length ? "از انتخاب واحد، درس‌های همین کلاس را اضافه کنید." : "ابتدا عضویت در کلاس را ثبت کنید."}
      />}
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
                    {new Date(ev.createdAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
                  </time>
                </div>
              </li>
            ))}
          </ol>
          {!history?.items.length && (
            <div className="planning-empty">تغییری ثبت نشده است.</div>
          )}
          <PageLinks
            page={history?.page || 1}
            total={history?.total || 0}
            size={20}
            label="صفحه‌بندی تاریخچه"
            href={(page) => href("history", page)}
          />
        </>
      )}
    </section>
  );
}
