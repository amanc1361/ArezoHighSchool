import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { SectionHeader } from "../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import Link from "next/link";
import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { YearSwitcher } from "../../../../../features/instructors/YearSwitcher";
import { calendarData } from "../../../../../features/calendar/server";
import { BlackoutAction } from "../../../../../features/calendar/BlackoutAction";
import { History } from "../../../../../features/calendar/History";
import {
  type Record,
  type Choice,
  type Page,
  date,
  duration,
  scopes,
} from "../../../../../features/calendar/types";
import "./calendar.css";
export default async function Calendar({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{
    year?: string;
    q?: string;
    scope?: string;
    page?: string;
  }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    root = "/workspace/" + encodeURIComponent(center) + "/calendar";
  if (
    !w?.grants.some(
      (g) =>
        g === "calendar.constraints.view" ||
        g === "calendar.constraints.manage",
    )
  )
    return <p>اختیار مشاهدهٔ محدودیت‌های تقویم را ندارید.</p>;
  const years = await calendarData<Page<Choice>>(
      center,
      "/years" + (q.year ? "?yearId=" + encodeURIComponent(q.year) : ""),
    ),
    year = years?.items[0],
    manage = w.grants.includes("calendar.constraints.manage"),
    data = year
      ? await calendarData<Page<Record>>(
          center,
          "/blackouts?" +
            new URLSearchParams({
              yearId: year.id,
              q: q.q || "",
              scope: q.scope || "",
              page: q.page || "1",
            }),
        )
      : null,
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({
        year: year?.id || "",
        q: q.q || "",
        scope: q.scope || "",
        page: String(page),
      });
  return (
    <section className="planning-page">
      <PageHeader
        title="تعطیلات و مسدودی منابع"
        description="محدودیت‌های تاریخ‌دار مرکز، فضای آموزشی و دبیران"
      />
      <SectionHeader
        title="سال تحصیلی"
        description={
          <>
            پیش از ساخت جلسات، تعطیلی مرکز، تعمیر فضا یا مسدودی دبیر را ثبت
            کنید. محدودیت‌های هم‌پوشان همگی اعمال می‌شوند.
          </>
        }
        actions={
          <YearSwitcher
            center={center}
            current={year}
            basePath="/calendar"
            endpoint={
              "/api/centers/" + encodeURIComponent(center) + "/calendar/years"
            }
          />
        }
      />
      {!year ? (
        <div className="planning-empty">
          <h2>
            {q.year
              ? "سال انتخاب‌شده در دسترس نیست"
              : "ابتدا سال تحصیلی را تعریف کنید"}
          </h2>
          <p>تعطیلات و مسدودی‌ها برای هر سال مستقل نگهداری می‌شوند.</p>
          {w.grants.includes("education.manage") && (
            <Link href={"/workspace/" + center + "/education"}>
              تعریف سال تحصیلی
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="calendar-year-context">
            <span>
              {date(year.startsOn)} تا {date(year.endsOn)}
            </span>
            <span>
              منطقهٔ زمانی <bdi>{year.timezone}</bdi>
            </span>
            <span>{data?.total.toLocaleString("fa")} مورد</span>
          </div>
          <ListPanel>
            <ListToolbar
              actions={
                <>
                  {manage && year.active && (
                    <BlackoutAction center={center} year={year} />
                  )}
                </>
              }
            >
              <form role="search">
                <input type="hidden" name="year" value={year.id} />
                <label>
                  جست‌وجوی مسدودی
                  <input
                    name="q"
                    defaultValue={q.q || ""}
                    placeholder="عنوان، دلیل یا نام منبع"
                    maxLength={100}
                  />
                </label>
                <label>
                  محدوده
                  <select name="scope" defaultValue={q.scope || ""}>
                    <option value="">همهٔ محدوده‌ها</option>
                    {Object.entries(scopes).map(([key, title]) => (
                      <option key={key} value={key}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <button>جست‌وجو</button>
                {(q.q || q.scope) && (
                  <Link href={root + "?year=" + year.id}>پاک‌کردن فیلترها</Link>
                )}
              </form>
            </ListToolbar>
            {!year.active && (
              <p className="calendar-note">
                سال غیرفعال است؛ برای محدودیت فعال، ابتدا وضعیت سال را بررسی
                کنید.
              </p>
            )}
            {data?.items.length ? (
              <div className="calendar-records">
                {data.items.map((record) => (
                  <article className="calendar-card" key={record.id}>
                    <div className="calendar-card-heading">
                      <div>
                        <span className="calendar-scope-badge">
                          {scopes[record.scope]}
                        </span>
                        <h3>{record.title}</h3>
                        <p>{record.resourceTitle}</p>
                      </div>
                      <span
                        className={
                          record.active
                            ? "calendar-status"
                            : "calendar-status inactive"
                        }
                      >
                        {record.active ? "فعال" : "غیرفعال"}
                      </span>
                    </div>
                    <div className="calendar-card-dates">
                      <div>
                        <small>بازهٔ تاریخ</small>
                        <strong>
                          {date(record.startsOn)} تا {date(record.endsOn)}
                        </strong>
                      </div>
                      <div>
                        <small>ساعت در هر روز</small>
                        <bdi>{duration(record)}</bdi>
                      </div>
                    </div>
                    <p className="calendar-reason">{record.reason}</p>
                    <div className="calendar-card-actions">
                      {manage && (
                        <BlackoutAction
                          center={center}
                          year={year}
                          initial={record}
                        />
                      )}
                    </div>
                    <History
                      key={record.id + ":" + record.revision}
                      center={center}
                      id={record.id}
                      timezone={year.timezone}
                    />
                  </article>
                ))}
              </div>
            ) : (
              <div className="planning-empty">
                <h2>
                  {q.q || q.scope
                    ? "مسدودی مطابق فیلتر پیدا نشد"
                    : "هنوز تعطیلی یا مسدودی ثبت نشده است"}
                </h2>
                <p>
                  {q.q || q.scope
                    ? "فیلترها را تغییر دهید یا پاک کنید."
                    : "با تعریف اولین محدودیت، روزها و ساعت‌های غیرقابل برنامه‌ریزی را مشخص کنید."}
                </p>
              </div>
            )}
            {data && data.total > 20 && (
              <PageLinks
                page={data?.page || 1}
                total={data?.total || 0}
                size={20}
                label="صفحه‌بندی مسدودی‌ها"
                href={(page) => href(page)}
              />
            )}
            <p className="calendar-note">
              این بخش محدودیت‌های تقویم را ثبت می‌کند. ساعات آزاد دبیر در
              «دبیران و ظرفیت تدریس» تعریف می‌شود. ثبت مسدودی، جلسه‌ای ایجاد یا
              لغو نمی‌کند.
            </p>
          </ListPanel>
        </>
      )}
    </section>
  );
}
