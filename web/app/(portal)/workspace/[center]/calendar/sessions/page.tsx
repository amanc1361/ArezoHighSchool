import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { YearSwitcher } from "../../../../../../features/instructors/YearSwitcher";
import { sessionData } from "../../../../../../features/sessions/server";
import {
  date,
  clock,
  type Draft,
  type Choice,
  type Page,
} from "../../../../../../features/sessions/types";
import { DeleteButton } from "../../../../../../features/deletion/DeleteButton";
import { RecordActions } from "../../../../../../features/deletion/RecordActions";
import "./sessions.css";
export default async function Sessions({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/sessions";
  if (
    !w?.grants.some(
      (g) => g === "calendar.drafts.view" || g === "calendar.drafts.manage",
    )
  )
    return <p>اختیار مشاهدهٔ پیش‌نویس جلسات را ندارید.</p>;
  const years = await sessionData<Page<Choice>>(
      center,
      "/options?" +
        new URLSearchParams({ kind: "years", yearId: q.year || "" }),
    ),
    year = years?.items[0],
    data = year
      ? await sessionData<Page<Draft>>(
          center,
          "?" +
            new URLSearchParams({
              yearId: year.id,
              q: q.q || "",
              page: q.page || "1",
            }),
        )
      : null,
    manage = w.grants.includes("calendar.drafts.manage"),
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
        title="جلسات و برنامه‌ریزی"
        description="پیش‌نویس جلسات و بررسی موانع پیش از رزرو و انتشار"
      />
      <div className="session-list-heading">
        <div>
          <span className="session-eyebrow">تقویم · {w.center.title}</span>
          <h2>{year?.title || "انتخاب سال تحصیلی"}</h2>
          <p>
            جلسه را به ارائهٔ درس متصل کنید و زمان، دبیران و فضا را بررسی کنید.
            این پیش‌نویس‌ها هنوز رزرو یا منتشر نشده‌اند.
          </p>
        </div>
        <YearSwitcher
          center={center}
          current={year}
          basePath="/calendar/sessions"
          endpoint={
            "/api/centers/" +
            encodeURIComponent(center) +
            "/session-drafts/options?kind=years"
          }
        />
      </div>
      {year ? (
        <>
          <div className="session-toolbar">
            <form role="search">
              <input type="hidden" name="year" value={year.id} />
              <label>
                جست‌وجوی جلسه
                <input
                  name="q"
                  defaultValue={q.q || ""}
                  placeholder="نام ارائه، کلاس، فضا یا یادداشت"
                />
              </label>
              <button>جست‌وجو</button>
              {q.q && (
                <Link href={root + "?year=" + year.id}>پاک‌کردن جست‌وجو</Link>
              )}
            </form>
            {manage && year.active && (
              <Link className="button" href={root + "/new?year=" + year.id}>
                + پیش‌نویس جلسه
              </Link>
            )}
          </div>
          <div className="session-list-count">
            <strong>{data?.total.toLocaleString("fa")} پیش‌نویس</strong>
            <span>
              بازبینی در تاریخ جلسه و بر اساس آخرین وضعیت تعاریف انجام می‌شود.
            </span>
          </div>
          {data?.items.length ? (
            <div className="session-draft-list">
              {data.items.map((draft) => (
                <article className="session-draft-card" key={draft.id}>
                  <div className="session-draft-card-header">
                    <span className="session-draft-state">
                      پیش‌نویس منتشرنشده
                    </span>
                    <small>
                      {draft.enabled
                        ? "در بررسی طرح لحاظ می‌شود"
                        : "از بررسی سایر پیش‌نویس‌ها کنار گذاشته شده"}
                    </small>
                  </div>
                  <h3>{draft.offeringTitle}</h3>
                  <p>
                    {draft.classTitle} · {draft.spaceTitle}
                  </p>
                  <div className="session-draft-time">
                    <strong>{date(draft.date)}</strong>
                    <bdi>
                      {clock(draft.startMinute)} – {clock(draft.endMinute)}
                    </bdi>
                    <span>
                      {draft.lessonKind === "theory" ? "نظری" : "عملی"} ·{" "}
                      {(draft.endMinute - draft.startMinute).toLocaleString(
                        "fa",
                      )}{" "}
                      دقیقه
                    </span>
                  </div>
                  <div className="session-draft-teachers">
                    {draft.instructors.map((teacher) => (
                      <span key={teacher.id}>{teacher.title}</span>
                    ))}
                  </div>
                  <RecordActions>
                    <Link
                      className="education-edit"
                      href={root + "/" + draft.id}
                    >
                      بازبینی و ویرایش
                    </Link>
                    <DeleteButton
                      center={center}
                      resource="session-drafts"
                      recordKey={draft.id}
                    />
                  </RecordActions>
                </article>
              ))}
            </div>
          ) : (
            <div className="planning-empty">
              <h2>
                {q.q
                  ? "جلسه‌ای با این جست‌وجو پیدا نشد"
                  : "هنوز پیش‌نویس جلسه‌ای ثبت نشده است"}
              </h2>
              <p>
                {q.q
                  ? "عبارت جست‌وجو را تغییر دهید."
                  : "ابتدا ارائهٔ درس و دبیران مجاز آن را تکمیل و سپس پیش‌نویس اولین جلسه را ایجاد کنید."}
              </p>
            </div>
          )}
          {data && data.total > 20 && (
            <nav className="instructor-pagination" aria-label="صفحه‌بندی جلسات">
              <span>
                {data.page > 1 && <Link href={href(data.page - 1)}>قبلی</Link>}
              </span>
              <span>صفحهٔ {data.page.toLocaleString("fa")}</span>
              <span>
                {data.page * 20 < data.total && (
                  <Link href={href(data.page + 1)}>بعدی</Link>
                )}
              </span>
            </nav>
          )}
        </>
      ) : (
        <div className="planning-empty">
          <h2>ابتدا سال تحصیلی را تعریف یا انتخاب کنید</h2>
          <Link href={"/workspace/" + center + "/education"}>
            ساختار آموزشی
          </Link>
        </div>
      )}
    </section>
  );
}
