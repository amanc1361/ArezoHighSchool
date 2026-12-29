import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { SectionHeader } from "../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import Link from "next/link";
import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { educationData } from "../../../../../features/education/server";
import type { Page, Year } from "../../../../../features/education/types";
import type { InstructorPage } from "../../../../../features/instructors/types";
import { hours } from "../../../../../features/instructors/types";
import { YearSwitcher } from "../../../../../features/instructors/YearSwitcher";
import "./instructors.css";
export default async function Instructors({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    query = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w ||
    w.role === "student" || w.role === "guardian" || !w.grants.some((g) => g === "education.view" || g === "education.manage")
  )
    return <p>اختیار مشاهدهٔ مشخصات آموزشی دبیران را ندارید.</p>;
  const root = "/workspace/" + encodeURIComponent(center),
    manage = w.grants.includes("education.manage");
  const years = await educationData<Page<Year>>(
      center,
      "/years?" + new URLSearchParams(query.year ? { id: query.year } : {}),
    ),
    year = query.year
      ? years?.items.find((y) => y.id === query.year)
      : (years?.items.find((y) => y.active) ?? years?.items[0]);
  const data = year
      ? await educationData<InstructorPage>(
          center,
          "/instructors?" +
            new URLSearchParams({
              yearId: year.id,
              q: query.q || "",
              page: query.page || "1",
            }),
        )
      : null,
    pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || 20)));
  const href = (page: number) =>
    root +
    "/instructors?" +
    new URLSearchParams({
      year: year?.id || "",
      q: query.q || "",
      page: String(page),
    });
  return (
    <section className="instructors-page">
      <PageHeader
        title="دبیران و ظرفیت تدریس"
        description="درس‌های قابل‌تدریس، زمان‌های آزاد و سقف ساعات هر دبیر"
      />
      <SectionHeader
        title={<>سال تحصیلی</>}
        description={
          <>
            دبیران فعال مرکز نمایش داده می‌شوند. مشخصات هر سال به‌صورت مستقل
            نگهداری می‌شود.
          </>
        }
        actions={<YearSwitcher center={center} current={year} />}
      />
      {!year ? (
        <div className="instructor-empty">
          <h3>
            {query.year
              ? "سال انتخاب‌شده در این مرکز پیدا نشد"
              : "ابتدا سال تحصیلی را تعریف کنید"}
          </h3>
          <p>مشخصات تدریس به سال تحصیلی وابسته است.</p>
          <Link href={root + "/education"}>رفتن به ساختار آموزشی</Link>
        </div>
      ) : (
        <>
          <ListPanel>
            <ListToolbar
              actions={
                <>
                  {w.grants.includes("members.view") && (
                    <Link
                      className="instructor-secondary"
                      href={root + "/members"}
                    >
                      مدیریت حساب و نقش دبیران ←
                    </Link>
                  )}
                </>
              }
            >
              <form role="search">
                <input type="hidden" name="year" value={year.id} />
                <label htmlFor="instructor-search">جست‌وجوی دبیر</label>
                <div>
                  <input
                    id="instructor-search"
                    name="q"
                    defaultValue={query.q}
                    placeholder="نام یا نام کاربری دبیر"
                  />
                  <button>جست‌وجو</button>
                </div>
              </form>
            </ListToolbar>
            <div className="instructor-directory">
              {data?.items.length ? (
                <table>
                  <thead>
                    <tr>
                      <th>دبیر</th>
                      <th>وضعیت اطلاعات</th>
                      <th>درس‌ها</th>
                      <th>سقف هفتگی</th>
                      <th>زمان آزاد هفته</th>
                      <th>عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((v) => (
                      <tr key={v.username}>
                        <td data-label="دبیر">
                          <strong>{v.name}</strong>
                          <small>{v.username}</small>
                        </td>
                        <td data-label="وضعیت اطلاعات">
                          <span
                            className={
                              "instructor-status " +
                              (v.revision ? "" : "pending")
                            }
                          >
                            {v.deleted
                              ? "پرونده حذف‌شده"
                              : v.revision
                                ? "ثبت‌شده"
                                : "نیازمند تکمیل"}
                          </span>
                        </td>
                        <td data-label="درس‌ها">
                          {v.deleted
                            ? "—"
                            : v.courseCount.toLocaleString("fa") + " درس"}
                        </td>
                        <td data-label="سقف هفتگی">
                          {v.revision
                            ? hours(v.weeklyMinutes, year.unitMinutes) + " ساعت"
                            : "—"}
                        </td>
                        <td data-label="زمان آزاد هفته">
                          {v.revision
                            ? hours(v.availabilityMinutes, year.unitMinutes) +
                              " ساعت"
                            : "—"}
                          {v.availabilityNeedsReview && <small className="instructor-status pending">زمان اعلامی دبیر برای بررسی</small>}
                        </td>
                        <td data-label="عملیات">
                          <RecordActions>
                            {v.deleted ? (
                              <>
                                <DeleteButton
                                  center={center}
                                  resource="instructors"
                                  recordKey={v.id}
                                  restore
                                />
                              </>
                            ) : (
                              <>
                                <Link
                                  href={
                                    root +
                                    "/instructors/" +
                                    encodeURIComponent(v.username) +
                                    "?year=" +
                                    year.id
                                  }
                                >
                                  {manage && year.active
                                    ? v.revision
                                      ? "ویرایش مشخصات"
                                      : "تکمیل مشخصات"
                                    : "مشاهده"}
                                </Link>
                                <DeleteButton
                                  center={center}
                                  resource="instructors"
                                  recordKey={v.id}
                                />
                              </>
                            )}
                          </RecordActions>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="instructor-empty">
                  <h3>
                    {query.q
                      ? "دبیری با این مشخصات پیدا نشد"
                      : "هنوز دبیر فعالی در این مرکز وجود ندارد"}
                  </h3>
                  <p>
                    {query.q
                      ? "عبارت دیگری را جست‌وجو کنید."
                      : "ابتدا حساب دبیر را در کاربران ثبت و نقش دبیر را برای این مرکز تعیین کنید."}
                  </p>
                </div>
              )}
            </div>
            {data && (
              <PageLinks
                page={data?.page || 1}
                total={data?.total || 0}
                size={20}
                label="صفحه‌بندی دبیران"
                href={(page) => href(page)}
              />
            )}
          </ListPanel>
        </>
      )}
      <div className="instructor-next">
        <strong>پیش‌نیاز برنامه‌ریزی کلاس</strong>
        <p>
          برای برنامه‌ریزی دقیق، درس‌های قابل‌تدریس، سقف ساعات و زمان‌های آزاد
          همهٔ دبیران را تکمیل کنید.
        </p>
      </div>
    </section>
  );
}
