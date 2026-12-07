import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import Link from "next/link";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../features/identity/server";
import { educationData } from "../../../../../features/education/server";
import type {
  Kind,
  Catalog,
  Year,
  Page,
} from "../../../../../features/education/types";
import {
  CatalogAction,
  YearAction,
} from "../../../../../features/education/RecordActions";
import "./education.css";
const tabs = {
  years: "سال و دوره",
  track: "رشته‌های تحصیلی",
  course: "درس‌ها",
  grade: "پایه‌ها",
};
function date(v: string) {
  return new Date(v + "T12:00:00Z").toLocaleDateString("fa-IR", {
    timeZone: "UTC",
  });
}
export default async function Education({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ tab?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w ||
    !w.grants.some((g) => g === "education.view" || g === "education.manage")
  )
    return <p>اختیار مشاهدهٔ ساختار آموزشی را ندارید.</p>;
  const manage = w.grants.includes("education.manage"),
    root = "/workspace/" + encodeURIComponent(center) + "/education",
    tab = (q.tab && q.tab in tabs ? q.tab : "years") as keyof typeof tabs;
  const search = new URLSearchParams({ q: q.q || "", page: q.page || "1" });
  const years =
    tab === "years"
      ? await educationData<Page<Year>>(center, "/years?" + search)
      : null;
  const catalog =
    tab !== "years"
      ? await educationData<Page<Catalog>>(
          center,
          "/catalog?" + search + "&kind=" + tab,
        )
      : null;
  const data = years || catalog,
    pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || 20))),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({ tab, q: q.q || "", page: String(page) });
  return (
    <section className="education-page">
      <PageHeader
        title="ساختار آموزشی"
        description="سال تحصیلی، رشته‌ها، درس‌ها و پایه‌های مرکز"
      />
      <nav className="education-tabs" aria-label="بخش‌های ساختار آموزشی">
        {Object.entries(tabs).map(([key, label]) => (
          <Link
            key={key}
            href={root + "?tab=" + key}
            aria-current={tab === key ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="education-overview">
        <div>
          <span className="education-eyebrow">آموزش · {w.center.title}</span>
          <h2>{tabs[tab]}</h2>
          <p>
            {tab === "years"
              ? "سال تحصیلی و دوره‌های آن را با بازهٔ زمانی مشخص تعریف کنید."
              : tab === "track"
                ? "ابتدا رشته و شاخهٔ تحصیلی را تعریف کنید؛ درس‌ها به رشته متصل می‌شوند."
                : tab === "course"
                  ? "درس‌های هر رشته را با نوع سالی‌واحدی یا پودمانی مدیریت کنید."
                  : "پایه‌های تحصیلی قابل استفاده در مرکز را تعریف کنید."}
          </p>
        </div>
        <div className="education-overview-stat">
          <strong>{(data?.total || 0).toLocaleString("fa")}</strong>
          <span>تعریف در فهرست</span>
        </div>
      </div>
      <div className="education-toolbar">
        <form role="search">
          <input type="hidden" name="tab" value={tab} />
          <label htmlFor="education-search">جست‌وجوی {tabs[tab]}</label>
          <div>
            <input
              id="education-search"
              name="q"
              defaultValue={q.q}
              placeholder="نام یا کد موردنظر"
            />
            <button>جست‌وجو</button>
          </div>
        </form>
        <div className="education-toolbar-actions">
          {manage &&
            (tab === "years" ? (
              <YearAction center={center} />
            ) : (
              <CatalogAction center={center} kind={tab as Kind} />
            ))}
        </div>
      </div>
      {years && years.items.length > 0 && (
        <div className="education-year-grid">
          {years.items.map((y) => (
            <article className="education-year-card" key={y.id}>
              <div className="education-card-head">
                <span
                  className={
                    "education-status " + (!y.active ? "inactive" : "")
                  }
                >
                  {y.active ? "فعال" : "غیرفعال"}
                </span>
                <small>{y.periods.length.toLocaleString("fa")} دوره</small>
              </div>
              <h3>{y.title}</h3>
              <p>
                {date(y.startsOn)} تا {date(y.endsOn)}
              </p>
              <div className="education-period-tags">
                {y.periods.map((p) => (
                  <span key={p.id}>{p.title}</span>
                ))}
              </div>
              <div className="education-year-unit">
                هر ساعت آموزشی{" "}
                <strong>{y.unitMinutes.toLocaleString("fa")} دقیقه</strong>
              </div>
              {manage && (
                <footer>
                  <YearAction center={center} initial={y} />
                  <div className="education-period-delete-list">
                    {y.periods.map((p) => (
                      <div key={p.id}>
                        <span>{p.title}</span>
                        <DeleteButton
                          center={center}
                          resource="periods"
                          recordKey={p.id}
                        />
                      </div>
                    ))}
                  </div>
                </footer>
              )}
            </article>
          ))}
        </div>
      )}
      {catalog && catalog.items.length > 0 && (
        <div className="education-table">
          <table>
            <thead>
              <tr>
                <th>عنوان و کد</th>
                {tab === "track" && <th>شاخهٔ تحصیلی</th>}
                {tab === "course" && (
                  <>
                    <th>نوع درس</th>
                    <th>پودمان‌ها</th>
                  </>
                )}
                <th>وضعیت</th>
                {manage && <th>عملیات</th>}
              </tr>
            </thead>
            <tbody>
              {catalog.items.map((v) => (
                <tr key={v.id}>
                  <td>
                    <strong>{v.title}</strong>
                    <small>{v.code}</small>
                  </td>
                  {tab === "track" && (
                    <td>
                      {v.branch === "technical"
                        ? "فنی و حرفه‌ای"
                        : "عمومی / نظری"}
                    </td>
                  )}
                  {tab === "course" && (
                    <>
                      <td>
                        {v.courseType === "modular" ? "پودمانی" : "سالی‌واحدی"}
                      </td>
                      <td>
                        {v.modules.length ? (
                          <details>
                            <summary>۵ پودمان</summary>
                            <ol>
                              {v.modules.map((m, i) => (
                                <li key={i}>{m}</li>
                              ))}
                            </ol>
                          </details>
                        ) : (
                          "—"
                        )}
                      </td>
                    </>
                  )}
                  <td>
                    <span
                      className={
                        "education-status " + (!v.active ? "inactive" : "")
                      }
                    >
                      {v.active ? "فعال" : "غیرفعال"}
                    </span>
                  </td>
                  {manage && (
                    <td>
                      <CatalogAction
                        center={center}
                        kind={tab as Kind}
                        initial={v}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.total === 0 && (
        <div className="education-empty">
          <span aria-hidden>◇</span>
          <h3>
            {q.q ? "نتیجه‌ای پیدا نشد" : "هنوز تعریفی در این بخش ثبت نشده"}
          </h3>
          <p>
            {q.q
              ? "عبارت دیگری را جست‌وجو کنید."
              : "از دکمهٔ تعریف جدید برای شروع استفاده کنید."}
          </p>
        </div>
      )}
      {data && (
        <nav
          className="members-pagination"
          aria-label="صفحه‌بندی ساختار آموزشی"
        >
          {data.page > 1 ? (
            <Link href={href(data.page - 1)}>قبلی</Link>
          ) : (
            <span>قبلی</span>
          )}
          <span>
            صفحهٔ {data.page.toLocaleString("fa")} از{" "}
            {pages.toLocaleString("fa")}
          </span>
          {data.page < pages ? (
            <Link href={href(data.page + 1)}>بعدی</Link>
          ) : (
            <span>بعدی</span>
          )}
        </nav>
      )}
    </section>
  );
}
