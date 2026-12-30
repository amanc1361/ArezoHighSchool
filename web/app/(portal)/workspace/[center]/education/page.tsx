import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { SectionHeader } from "../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { YearList } from "../../../../../features/education/YearList";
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
      {tab !== "years" && (
        <SectionHeader
          title={<>{tabs[tab]}</>}
          description={
            <>
              {tab === "track"
                ? "ابتدا رشته و شاخهٔ تحصیلی را تعریف کنید؛ درس‌ها به رشته متصل می‌شوند."
                : tab === "course"
                  ? "درس‌های هر رشته را با نوع سالی‌واحدی یا پودمانی مدیریت کنید."
                  : "پایه‌های تحصیلی قابل استفاده در مرکز را تعریف کنید."}
            </>
          }
          count={data?.total}
        />
      )}
      <ListPanel>
        <ListToolbar
          actions={
            <>
              <div className="education-toolbar-actions">
                {manage &&
                  (tab === "years" ? (
                    <YearAction center={center} />
                  ) : (
                    <CatalogAction center={center} kind={tab as Kind} />
                  ))}
              </div>
            </>
          }
        >
          <form role="search">
            <input type="hidden" name="tab" value={tab} />
            <label htmlFor="education-search">
              جست‌وجوی {tabs[tab]}
              {tab === "years" && data
                ? ` · ${data.total.toLocaleString("fa")} سال تحصیلی`
                : ""}
            </label>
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
        </ListToolbar>
        {years && years.items.length > 0 && (
          <YearList years={years.items} center={center} manage={manage} />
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
                    <td data-label="عنوان و کد">
                      <strong>{v.title}</strong>
                      <small>{v.code}</small>
                    </td>
                    {tab === "track" && (
                      <td data-label="شاخهٔ تحصیلی">
                        {v.branch === "technical"
                          ? "فنی و حرفه‌ای"
                          : "عمومی / نظری"}
                      </td>
                    )}
                    {tab === "course" && (
                      <>
                        <td data-label="نوع درس">
                          {v.courseType === "modular"
                            ? "پودمانی"
                            : "سالی‌واحدی"}
                        </td>
                        <td data-label="پودمان‌ها">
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
                    <td data-label="وضعیت">
                      <span
                        className={
                          "education-status " + (!v.active ? "inactive" : "")
                        }
                      >
                        {v.active ? "فعال" : "غیرفعال"}
                      </span>
                    </td>
                    {manage && (
                      <td data-label="عملیات">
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
          <PageLinks
            page={data?.page || 1}
            total={data?.total || 0}
            size={20}
            label="صفحه‌بندی ساختار آموزشی"
            href={(page) => href(page)}
          />
        )}
      </ListPanel>
    </section>
  );
}
