import { ListPanel } from "../../../../../../features/workspace/ListPanel";
import { ListToolbar } from "../../../../../../features/workspace/ListToolbar";
import { SectionHeader } from "../../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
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
      <SectionHeader
        title="سال تحصیلی"
        description={
          <>
            ساعت‌بندی هر دوره را یک‌بار تعریف کنید؛ جدول برنامهٔ کلاس‌ها از همین
            الگو استفاده خواهد کرد.
          </>
        }
        actions={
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
        }
      />
      {year ? (
        <>
          <ListPanel>
            <ListToolbar
              actions={
                <>
                  {manage && year.active && (
                    <Link
                      className="button"
                      href={root + "/new?year=" + year.id}
                    >
                      + تعریف ساعت‌بندی
                    </Link>
                  )}
                </>
              }
            >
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
            </ListToolbar>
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
                      <Link
                        className="secondary button"
                        href={root + "/" + v.id}
                      >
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
              <PageLinks
                page={data?.page || 1}
                total={data?.total || 0}
                size={data?.pageSize || 20}
                label="صفحه‌بندی ساعت‌بندی‌ها"
                href={(page) => href(page)}
              />
            )}
          </ListPanel>
        </>
      ) : (
        <div className="bell-empty">
          ابتدا سال و دورهٔ تحصیلی را در ساختار آموزشی تعریف کنید.
        </div>
      )}
    </section>
  );
}
