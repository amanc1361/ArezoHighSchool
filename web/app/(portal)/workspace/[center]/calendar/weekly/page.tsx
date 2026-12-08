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
  type Record,
  type Choice,
  type Page,
} from "../../../../../../features/weekly/types";
import { PlanList } from "../../../../../../features/weekly/PlanList";
import styles from "../../../../../../features/weekly/plan-directory.module.css";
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
    <section className={`planning-page weekly-page ${styles.directory}`}>
      <PageHeader
        title="جدول هفتگی مدرسه"
        description="چیدمان گرافیکی درس، دبیر و فضای برگزاری بر اساس زنگ‌های مدرسه"
      />
      <SectionHeader
        title="طرح‌های هفتگی"
        count={data?.total}
        countLabel="طرح"
        description={
          <>
            فعال بودن طرح به معنی انتشار برنامه نیست. برای چیدن درس‌ها، بررسی
            تداخل و انتشار، میزکار همان طرح را باز کنید.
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
          {!year.active && (
            <p className={styles.notice}>
              سال انتخاب‌شده غیرفعال است. برای ساخت طرح جدید، یک سال تحصیلی فعال
              انتخاب کنید.
            </p>
          )}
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
                <label htmlFor="weekly-plan-search">جست‌وجوی طرح</label>
                <div>
                  <input
                    id="weekly-plan-search"
                    name="q"
                    defaultValue={q.q || ""}
                    placeholder="عنوان برنامهٔ هفتگی"
                  />
                  <button>جست‌وجو</button>
                </div>
                {q.q && <Link href={root + "?year=" + year.id}>پاک‌کردن</Link>}
              </form>
            </ListToolbar>
            {data?.items.length ? (
              <PlanList
                plans={data.items}
                root={root}
                center={center}
                manage={manage}
              />
            ) : (
              <div className={styles.empty}>
                <h2>
                  {q.q
                    ? "طرحی با این عنوان پیدا نشد"
                    : "هنوز برنامهٔ هفتگی نساخته‌اید"}
                </h2>
                <p>
                  {q.q
                    ? "عنوان دیگری جست‌وجو کنید یا فهرست همهٔ طرح‌های این سال را ببینید."
                    : "ابتدا روزها و زنگ‌های مدرسه را مشخص کنید؛ سپس یک طرح بسازید و کلاس‌ها و درس‌ها را در آن بچینید."}
                </p>
                <div className={styles.emptyActions}>
                  {q.q ? (
                    <Link href={root + "?year=" + year.id}>
                      نمایش همهٔ طرح‌ها
                    </Link>
                  ) : (
                    <>
                      <Link
                        href={
                          "/workspace/" +
                          encodeURIComponent(center) +
                          "/calendar/bells?year=" +
                          year.id
                        }
                      >
                        روزها و زنگ‌های مدرسه
                      </Link>
                      {manage && year.active && (
                        <Link href={root + "/new?year=" + year.id}>
                          ساخت طرح هفتگی
                        </Link>
                      )}
                    </>
                  )}
                </div>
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
        <div className={styles.empty}>
          <h2>سال تحصیلی قابل انتخابی وجود ندارد</h2>
          <p>برای برنامه‌ریزی، ابتدا سال تحصیلی و دورهٔ آن را تعریف کنید.</p>
          <Link
            href={
              "/workspace/" +
              encodeURIComponent(center) +
              "/education?tab=years"
            }
          >
            رفتن به ساختار آموزشی
          </Link>
        </div>
      )}
    </section>
  );
}
