import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { SectionHeader } from "../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import Link from "next/link";
import { PlanningCell } from "../../../../../features/planning/PlanningCell";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../features/identity/server";
import { educationData } from "../../../../../features/education/server";
import type { Year } from "../../../../../features/education/types";
import { YearSwitcher } from "../../../../../features/instructors/YearSwitcher";
import { ClassAction } from "../../../../../features/planning/RecordActions";
import type {
  ClassRecord,
  Offering,
  Page,
} from "../../../../../features/planning/types";
import "../resources/planning.css";
export default async function Teaching({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{
    year?: string;
    tab?: string;
    q?: string;
    page?: string;
  }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w ||
    w.role === "student" || w.role === "guardian" || !w.grants.some((g) => g === "education.view" || g === "education.manage")
  )
    return <p>اختیار مشاهدهٔ کلاس‌ها و ارائه‌ها ندارید.</p>;
  const root = "/workspace/" + encodeURIComponent(center) + "/teaching",
    tab = q.tab === "offerings" ? "offerings" : "classes",
    manage = w.grants.includes("education.manage"),
    years = await educationData<Page<Year>>(
      center,
      "/years?" + new URLSearchParams(q.year ? { id: q.year } : {}),
    ),
    year = q.year
      ? years?.items.find((y) => y.id === q.year)
      : (years?.items.find((y) => y.active) ?? years?.items[0]);
  const suffix = new URLSearchParams({
      yearId: year?.id || "",
      q: q.q || "",
      page: q.page || "1",
    }),
    classes =
      year && tab === "classes"
        ? await educationData<Page<ClassRecord>>(center, "/classes?" + suffix)
        : null,
    offerings =
      year && tab === "offerings"
        ? await educationData<Page<Offering>>(center, "/offerings?" + suffix)
        : null,
    data = classes || offerings,
    pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || 20))),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({
        year: year?.id || "",
        tab,
        q: q.q || "",
        page: String(page),
      });
  return (
    <section className="planning-page">
      <PageHeader
        title="کلاس‌ها و ارائهٔ درس"
        description="ساختار کلاس، دبیران، ساعات مصوب و فضای پیشنهادی هر درس"
      />
      <SectionHeader
        title={<>سال تحصیلی</>}
        description={<>هر ارائه به یک دوره، کلاس و درس همین سال متصل می‌شود.</>}
        actions={
          <YearSwitcher center={center} current={year} basePath="/teaching" />
        }
      />
      {year ? (
        <>
          <nav className="planning-tabs" aria-label="بخش‌های کلاس و ارائه">
            <Link
              href={root + "?year=" + year.id}
              aria-current={tab === "classes" ? "page" : undefined}
            >
              کلاس‌ها
            </Link>
            <Link
              href={root + "?tab=offerings&year=" + year.id}
              aria-current={tab === "offerings" ? "page" : undefined}
            >
              ارائه‌های درس
            </Link>
          </nav>
          <ListPanel>
            <ListToolbar
              actions={
                <>
                  {manage &&
                    year.active &&
                    (tab === "classes" ? (
                      <ClassAction center={center} year={year} />
                    ) : (
                      <Link
                        className="button"
                        href={root + "/new?year=" + year.id}
                      >
                        + تعریف ارائهٔ درس
                      </Link>
                    ))}
                </>
              }
            >
              <form role="search">
                <input type="hidden" name="year" value={year.id} />
                <input type="hidden" name="tab" value={tab} />
                <label htmlFor="teaching-search">
                  {tab === "classes" ? "جست‌وجوی کلاس" : "جست‌وجوی ارائه"}
                </label>
                <div>
                  <input
                    id="teaching-search"
                    name="q"
                    defaultValue={q.q}
                    placeholder="عنوان یا کد موردنظر"
                  />
                  <button>جست‌وجو</button>
                </div>
              </form>
            </ListToolbar>
            {data?.items.length ? (
              <div className="planning-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">
                        {classes ? "نام و کد کلاس" : "عنوان و درس"}
                      </th>
                      {classes ? (
                        <>
                          <th scope="col">رشته و پایه</th>
                          <th scope="col">ظرفیت</th>
                        </>
                      ) : (
                        <>
                          <th scope="col">کلاس و دوره</th>
                          <th scope="col">دبیران و ساعات</th>
                          <th scope="col">فضای پیشنهادی</th>
                        </>
                      )}
                      <th scope="col">وضعیت</th>
                      <th scope="col">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classes
                      ? classes.items.map((v) => (
                          <tr key={v.id}>
                            <PlanningCell label="کلاس">
                              <strong>{v.title}</strong>
                              <small>{v.code}</small>
                            </PlanningCell>
                            <PlanningCell label="رشته و پایه">
                              {v.trackTitle}
                              <small>{v.gradeTitle}</small>
                            </PlanningCell>
                            <PlanningCell label="ظرفیت">
                              {v.capacity.toLocaleString("fa")} نفر
                            </PlanningCell>
                            <PlanningCell label="وضعیت">
                              <span className="planning-status">
                                {v.active ? "فعال" : "غیرفعال"}
                              </span>
                            </PlanningCell>
                            <PlanningCell label="عملیات">
                              {manage && year.active ? (
                                <ClassAction
                                  center={center}
                                  year={year}
                                  initial={v}
                                />
                              ) : (
                                "فقط مشاهده"
                              )}
                            </PlanningCell>
                          </tr>
                        ))
                      : offerings?.items.map((v) => (
                          <tr key={v.id}>
                            <PlanningCell label="ارائه و درس">
                              <strong>{v.title}</strong>
                              <small>{v.courseTitle}</small>
                            </PlanningCell>
                            <PlanningCell label="کلاس و دوره">
                              {v.classTitle}
                              <small>{v.periodTitle}</small>
                            </PlanningCell>
                            <PlanningCell label="دبیران و ساعات">
                              {v.instructors.length.toLocaleString("fa")} دبیر
                              <small>
                                {(
                                  (v.theoryMinutes + v.practicalMinutes) /
                                  year.unitMinutes
                                ).toLocaleString("fa")}{" "}
                                ساعت مصوب
                              </small>
                            </PlanningCell>
                            <PlanningCell label="فضای پیشنهادی">
                              {v.spaceTitle}
                              <small>
                                {v.capacity.toLocaleString("fa")} نفر
                              </small>
                            </PlanningCell>
                            <PlanningCell label="وضعیت">
                              <span
                                className={
                                  "planning-status " +
                                  (v.blockers.length ? "warning" : "")
                                }
                              >
                                {!v.active
                                  ? "غیرفعال"
                                  : v.blockers.length
                                    ? "نیازمند بازبینی"
                                    : "مشخصات معتبر"}
                              </span>
                            </PlanningCell>
                            <PlanningCell label="عملیات">
                              <RecordActions>
                                <Link href={root + "/" + v.id}>
                                  مشاهدهٔ ارائه
                                </Link>
                                <DeleteButton
                                  center={center}
                                  resource="offerings"
                                  recordKey={v.id}
                                />
                              </RecordActions>
                            </PlanningCell>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="planning-empty">
                <span aria-hidden>◇</span>
                <h3>
                  {q.q
                    ? "نتیجه‌ای پیدا نشد"
                    : tab === "classes"
                      ? "هنوز کلاسی در این سال تعریف نشده"
                      : "هنوز ارائه‌ای در این سال تعریف نشده"}
                </h3>
                <p>
                  {tab === "classes"
                    ? "برای هر کلاس، رشته، پایه و ظرفیت را مشخص کنید."
                    : "پس از تعریف کلاس و تکمیل مشخصات دبیران، درس را همراه منابع موردنیاز ارائه کنید."}
                </p>
              </div>
            )}
            {data && (
              <PageLinks
                page={data?.page || 1}
                total={data?.total || 0}
                size={20}
                label="صفحه‌بندی کلاس و ارائه"
                href={(page) => href(page)}
              />
            )}
          </ListPanel>
        </>
      ) : (
        <div className="planning-empty">
          <h3>سال تحصیلی پیدا نشد</h3>
          <p>ابتدا سال و دوره‌های آن را در ساختار آموزشی تعریف کنید.</p>
          <Link href={"/workspace/" + center + "/education"}>
            ساختار آموزشی ←
          </Link>
        </div>
      )}
    </section>
  );
}
