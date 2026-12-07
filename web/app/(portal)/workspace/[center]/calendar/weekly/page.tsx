import { ListToolbar } from "../../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../../features/workspace/ListPanel";
import { SectionHeader } from "../../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { YearSwitcher } from "../../../../../../features/instructors/YearSwitcher";
import { weeklyData } from "../../../../../../features/weekly/server";
import {
  date,
  type Record,
  type Choice,
  type Page,
} from "../../../../../../features/weekly/types";
import { DeleteButton } from "../../../../../../features/deletion/DeleteButton";
import { RecordActions } from "../../../../../../features/deletion/RecordActions";
import "./weekly.css";
export default async function Weekly({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/weekly";
  if (
    !w?.grants.some(
      (g) => g === "calendar.weekly.view" || g === "calendar.weekly.manage",
    )
  )
    return <p>اختیار مشاهدهٔ جدول هفتگی را ندارید.</p>;
  const years = await weeklyData<Page<Choice>>(
      center,
      "/years?" + new URLSearchParams({ yearId: q.year || "" }),
    ),
    year = years?.items[0],
    data = year
      ? await weeklyData<Page<Record>>(
          center,
          "?" +
            new URLSearchParams({
              yearId: year.id,
              q: q.q || "",
              page: q.page || "1",
            }),
        )
      : null,
    manage = w.grants.includes("calendar.weekly.manage"),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({
        year: year?.id || "",
        q: q.q || "",
        page: String(page),
      });
  return (
    <section className="planning-page weekly-page">
      <PageHeader
        title="جدول هفتگی مدرسه"
        description="چیدمان گرافیکی درس، دبیر و فضای برگزاری بر اساس زنگ‌های مدرسه"
      />
      <SectionHeader
        title="سال تحصیلی"
        description={
          <>
            برای هر طرح، ساعت‌بندی و کلاس‌ها را انتخاب کنید و درس‌ها را در
            خانه‌های جدول قرار دهید.
          </>
        }
        actions={
          <YearSwitcher
            center={center}
            current={year}
            basePath="/calendar/weekly"
            endpoint={
              "/api/centers/" +
              encodeURIComponent(center) +
              "/weekly-plans/years"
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
                      + طرح هفتگی جدید
                    </Link>
                  )}
                </>
              }
            >
              <form role="search">
                <input type="hidden" name="year" value={year.id} />
                <label>
                  جست‌وجوی طرح
                  <input
                    name="q"
                    defaultValue={q.q || ""}
                    placeholder="عنوان برنامهٔ هفتگی"
                  />
                </label>
                <button>جست‌وجو</button>
                {q.q && <Link href={root + "?year=" + year.id}>پاک‌کردن</Link>}
              </form>
            </ListToolbar>
            <div className="weekly-list-summary">
              <strong>{(data?.total || 0).toLocaleString("fa")} طرح</strong>
              <span>
                هر طرح مستقل است؛ طرح‌های جایگزین با هم ادغام یا منتشر نمی‌شوند.
              </span>
            </div>
            {data?.items.length ? (
              <div className="weekly-plan-cards">
                {data.items.map((v) => (
                  <article key={v.id} className="weekly-plan-card">
                    <header>
                      <span className="weekly-badge">
                        پیش‌نویس {v.active ? "فعال" : "غیرفعال"}
                      </span>
                      <small>نسخهٔ {v.revision.toLocaleString("fa")}</small>
                    </header>
                    <h3>
                      <Link href={root + "/" + v.id}>{v.title}</Link>
                    </h3>
                    <p>
                      {v.pattern.title} · نسخهٔ{" "}
                      {v.pattern.revision.toLocaleString("fa")}
                    </p>
                    <p>
                      {date(v.pattern.startsOn)} تا {date(v.pattern.endsOn)}
                    </p>
                    <div className="weekly-card-counts">
                      <span>{v.classIds.length.toLocaleString("fa")} کلاس</span>
                      <span>
                        {v.entries.length.toLocaleString("fa")} جلسهٔ هفتگی
                      </span>
                    </div>
                    <footer>
                      <Link
                        className="button secondary"
                        href={root + "/" + v.id}
                      >
                        {manage ? "بازکردن میزکار" : "مشاهدهٔ جدول"}
                      </Link>
                      <RecordActions>
                        <DeleteButton
                          center={center}
                          resource="weekly-plans"
                          recordKey={v.id}
                        />
                      </RecordActions>
                    </footer>
                  </article>
                ))}
              </div>
            ) : (
              <div className="weekly-empty">
                <h2>
                  {q.q
                    ? "طرحی با این عنوان پیدا نشد."
                    : "هنوز طرح هفتگی ثبت نشده است."}
                </h2>
                <p>
                  برای شروع، ساعت‌بندی مدرسه را تعریف کنید و سپس یک طرح هفتگی
                  بسازید.
                </p>
                <Link
                  href={
                    "/workspace/" + center + "/calendar/bells?year=" + year.id
                  }
                >
                  رفتن به روزها و زنگ‌های مدرسه
                </Link>
              </div>
            )}
            {data && (
              <PageLinks
                page={data?.page || 1}
                total={data?.total || 0}
                size={data?.pageSize || 20}
                label="صفحه‌بندی طرح‌ها"
                href={(page) => href(page)}
              />
            )}
          </ListPanel>
        </>
      ) : (
        <div className="weekly-empty">ابتدا سال و دورهٔ تحصیلی تعریف کنید.</div>
      )}
    </section>
  );
}
