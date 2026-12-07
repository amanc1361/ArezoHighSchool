import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { YearSwitcher } from "../../../../../../features/instructors/YearSwitcher";
import { bellData } from "../../../../../../features/timetable/server";
import {
  date,
  type BellRecord,
  type BellChoice,
  type Page,
} from "../../../../../../features/timetable/types";
import { DeleteButton } from "../../../../../../features/deletion/DeleteButton";
import { RecordActions } from "../../../../../../features/deletion/RecordActions";
import "./bells.css";
export default async function Bells({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/bells";
  if (
    !w?.grants.some(
      (g) => g === "calendar.bells.view" || g === "calendar.bells.manage",
    )
  )
    return <p>اختیار مشاهدهٔ ساعت‌بندی مدرسه را ندارید.</p>;
  const years = await bellData<Page<BellChoice>>(
      center,
      "/years?" + new URLSearchParams({ yearId: q.year || "" }),
    ),
    year = years?.items[0],
    data = year
      ? await bellData<Page<BellRecord>>(
          center,
          "?" +
            new URLSearchParams({
              yearId: year.id,
              q: q.q || "",
              page: q.page || "1",
            }),
        )
      : null,
    manage = w.grants.includes("calendar.bells.manage"),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({
        year: year?.id || "",
        q: q.q || "",
        page: String(page),
      });
  return (
    <section className="planning-page bell-page">
      <PageHeader
        title="روزها و زنگ‌های مدرسه"
        description="تعریف شیفت، روزهای کاری، زنگ تدریس و استراحت برای برنامهٔ هفتگی"
      />
      <div className="bell-page-heading">
        <div>
          <span className="bell-eyebrow">تقویم · {w.center.title}</span>
          <h2>{year?.title || "انتخاب سال تحصیلی"}</h2>
          <p>
            ساعت‌بندی هر دوره را یک‌بار تعریف کنید؛ جدول برنامهٔ کلاس‌ها از همین
            الگو استفاده خواهد کرد.
          </p>
        </div>
        <YearSwitcher
          center={center}
          current={year}
          basePath="/calendar/bells"
          endpoint={
            "/api/centers/" +
            encodeURIComponent(center) +
            "/bell-patterns/years"
          }
        />
      </div>
      {year ? (
        <>
          <div className="bell-toolbar">
            <form role="search">
              <input type="hidden" name="year" value={year.id} />
              <label>
                جست‌وجوی ساعت‌بندی
                <input
                  name="q"
                  defaultValue={q.q || ""}
                  placeholder="عنوان الگو"
                />
              </label>
              <button>جست‌وجو</button>
              {q.q && <Link href={root + "?year=" + year.id}>پاک‌کردن</Link>}
            </form>
            {manage && year.active && (
              <Link className="button" href={root + "/new?year=" + year.id}>
                + تعریف ساعت‌بندی
              </Link>
            )}
          </div>
          <div className="bell-list-summary">
            <strong>{(data?.total || 0).toLocaleString("fa")} الگو</strong>
            <span>الگوهای مستقل برای دوره‌ها یا شیفت‌بندی‌های متفاوت</span>
          </div>
          {data?.items.length ? (
            <div className="bell-cards">
              {data.items.map((v) => (
                <article key={v.id} className="bell-card">
                  <header>
                    <span className="bell-status">
                      {v.active ? "فعال" : "غیرفعال"}
                    </span>
                    <small>نسخهٔ {v.revision.toLocaleString("fa")}</small>
                  </header>
                  <h3>
                    <Link href={root + "/" + v.id}>{v.title}</Link>
                  </h3>
                  <p>
                    {date(v.startsOn)} تا {date(v.endsOn)}
                  </p>
                  <div className="bell-card-counts">
                    <span>{v.shifts.length.toLocaleString("fa")} شیفت</span>
                    <span>
                      {new Set(
                        v.slots.map((s) => s.weekday),
                      ).size.toLocaleString("fa")}{" "}
                      روز
                    </span>
                    <span>
                      {v.slots
                        .filter((s) => s.kind === "teaching")
                        .length.toLocaleString("fa")}{" "}
                      زنگ هفتگی
                    </span>
                  </div>
                  <footer>
                    <Link className="secondary button" href={root + "/" + v.id}>
                      {manage ? "مشاهده و ویرایش" : "مشاهدهٔ ساعت‌بندی"}
                    </Link>
                    <RecordActions>
                      <DeleteButton
                        center={center}
                        resource="bell-patterns"
                        recordKey={v.id}
                      />
                    </RecordActions>
                  </footer>
                </article>
              ))}
            </div>
          ) : (
            <div className="bell-empty">
              <strong>
                {q.q
                  ? "الگویی با این عنوان پیدا نشد."
                  : "ساعت‌بندی این سال هنوز تعریف نشده است."}
              </strong>
              <p>
                ابتدا الگو را ایجاد و روزها، شیفت‌ها و زنگ‌ها را تنظیم کنید.
              </p>
            </div>
          )}
          {data && (
            <nav
              className="bell-pagination"
              aria-label="صفحه‌بندی ساعت‌بندی‌ها"
            >
              {data.page > 1 ? (
                <Link href={href(data.page - 1)}>قبلی</Link>
              ) : (
                <span>قبلی</span>
              )}
              <span>
                صفحهٔ {data.page.toLocaleString("fa")} از{" "}
                {Math.max(
                  1,
                  Math.ceil(data.total / data.pageSize),
                ).toLocaleString("fa")}
              </span>
              {data.page * data.pageSize < data.total ? (
                <Link href={href(data.page + 1)}>بعدی</Link>
              ) : (
                <span>بعدی</span>
              )}
            </nav>
          )}
        </>
      ) : (
        <div className="bell-empty">
          ابتدا سال و دورهٔ تحصیلی را در ساختار آموزشی تعریف کنید.
        </div>
      )}
    </section>
  );
}
