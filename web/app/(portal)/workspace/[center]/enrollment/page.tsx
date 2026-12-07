import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { SectionHeader } from "../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import Link from "next/link";
import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { enrollmentData } from "../../../../../features/enrollment/server";
import { ProfileAction } from "../../../../../features/enrollment/ProfileAction";
import { YearSwitcher } from "../../../../../features/instructors/YearSwitcher";
import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import { PlanningCell } from "../../../../../features/planning/PlanningCell";
import {
  date,
  type Profile,
  type Year,
  type Page,
} from "../../../../../features/enrollment/types";
import "./enrollment.css";
export default async function Enrollments({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w?.grants.some((g) => g === "enrollment.view" || g === "enrollment.manage")
  )
    return <p>اختیار مشاهدهٔ ثبت‌نام را ندارید.</p>;
  const root = `/workspace/${encodeURIComponent(center)}/enrollment`,
    api = `/api/centers/${encodeURIComponent(center)}/enrollment`,
    manage = w.grants.includes("enrollment.manage"),
    years = await enrollmentData<Page<Year>>(
      center,
      "/years?" + new URLSearchParams(q.year ? { id: q.year } : {}),
    ),
    year =
      years?.items.find((y) => y.id === q.year) ||
      years?.items.find((y) => y.active) ||
      years?.items[0];
  const data = year
      ? await enrollmentData<Page<Profile>>(
          center,
          "?" +
            new URLSearchParams({
              yearId: year.id,
              q: q.q || "",
              page: q.page || "1",
            }),
        )
      : null,
    pages = Math.max(1, Math.ceil((data?.total || 0) / 20)),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({
        year: year?.id || "",
        q: q.q || "",
        page: String(page),
      });
  return (
    <section className="planning-page">
      <PageHeader
        title="ثبت‌نام و انتخاب واحد"
        description="پروندهٔ سالانهٔ هنرجو، عضویت تاریخ‌دار در کلاس و انتخاب درس"
      />
      <SectionHeader
        title={<>سال تحصیلی</>}
        description={
          <>
            هر هنرجو یک حساب و برای هر سال یک پروندهٔ مستقل دارد. تغییر کلاس،
            سابقهٔ قبلی را پاک نمی‌کند.
          </>
        }
        actions={
          <YearSwitcher
            center={center}
            current={year}
            basePath="/enrollment"
            endpoint={api + "/years"}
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
                    <ProfileAction center={center} year={year} />
                  )}
                </>
              }
            >
              <form role="search">
                <input type="hidden" name="year" value={year.id} />
                <label htmlFor="enrollment-search">جست‌وجوی هنرجو</label>
                <div>
                  <input
                    id="enrollment-search"
                    name="q"
                    defaultValue={q.q || ""}
                    placeholder="نام، نام کاربری یا شماره موبایل"
                  />
                  <button>جست‌وجو</button>
                </div>
              </form>
            </ListToolbar>
            <div className="enrollment-list-heading">
              <strong>
                {(data?.total || 0).toLocaleString("fa")} پروندهٔ سالانه
              </strong>
              <span>عضویت کلاس و درس‌ها را از پروندهٔ هنرجو مدیریت کنید.</span>
            </div>
            {data?.items.length ? (
              <div className="planning-table">
                <table>
                  <thead>
                    <tr>
                      <th>هنرجو</th>
                      <th>رشته و پایه</th>
                      <th>بازهٔ ثبت‌نام</th>
                      <th>عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((p) => (
                      <tr key={p.id}>
                        <PlanningCell label="هنرجو">
                          <strong>{p.name}</strong>
                          <small>
                            <bdi>{p.username}</bdi>
                          </small>
                        </PlanningCell>
                        <PlanningCell label="رشته و پایه">
                          <strong>{p.trackTitle}</strong>
                          <small>{p.gradeTitle}</small>
                        </PlanningCell>
                        <PlanningCell label="بازهٔ ثبت‌نام">
                          {date(p.startsOn)}
                          <small>تا {date(p.endsOn)}</small>
                        </PlanningCell>
                        <PlanningCell label="عملیات">
                          <RecordActions>
                            <Link href={root + "/" + p.id}>
                              پرونده و انتخاب واحد
                            </Link>
                            <DeleteButton
                              center={center}
                              resource="enrollments"
                              recordKey={p.id}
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
                    ? "هنرجویی با این مشخصات پیدا نشد"
                    : "هنوز ثبت‌نامی در این سال ثبت نشده است"}
                </h3>
                <p>
                  برای شروع، هنرجوی دارای حساب فعال را در همین سال ثبت‌نام کنید.
                </p>
              </div>
            )}
            <PageLinks
              page={data?.page || 1}
              total={data?.total || 0}
              size={20}
              label="صفحه‌بندی ثبت‌نام"
              href={(page) => href(page)}
            />
          </ListPanel>
        </>
      ) : (
        <div className="planning-empty">
          <h3>ابتدا سال تحصیلی را تعریف کنید</h3>
          <Link href={"/workspace/" + center + "/education"}>
            ساختار آموزشی
          </Link>
        </div>
      )}
    </section>
  );
}
