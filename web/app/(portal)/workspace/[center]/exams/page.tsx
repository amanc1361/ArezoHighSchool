import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import Link from "next/link";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../features/identity/server";
import { examData, type ExamList } from "../../../../../features/exams/server";
import "./exams.css";
export default async function Exams({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { center } = await params,
    query = await searchParams;
  const [w, data] = await Promise.all([
    currentWorkspace(center),
    examData<ExamList>(center, "?" + new URLSearchParams(query)),
  ]);
  if (!data) return <p>دسترسی آزمون‌های این مرکز را ندارید.</p>;
  const staff =
      w?.grants.includes("exams.design") || w?.grants.includes("exams.publish"),
    root = "/workspace/" + encodeURIComponent(center) + "/exams";
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize)),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({ q: query.q || "", page: String(page) });
  return (
    <section className="stack">
      <PageHeader
        title={staff ? "مدیریت آزمون‌ها" : "آزمون‌های من"}
        description={data.total.toLocaleString("fa") + " آزمون در دسترس"}
      />
      <div className="exam-list-toolbar">
        <form role="search">
          <label htmlFor="exam-search">جست‌وجوی آزمون</label>
          <div>
            <input
              id="exam-search"
              name="q"
              defaultValue={query.q}
              placeholder="عنوان آزمون"
            />
            <button>جست‌وجو</button>
          </div>
        </form>
        {w?.grants.includes("exams.design") && (
          <Link className="button" href={root + "/new"}>
            + ساخت آزمون
          </Link>
        )}
      </div>
      <div className="exam-list">
        {data.items.map((item) => (
          <article key={item.id}>
            <div>
              <span className="exam-status">
                {item.published ? "منتشرشده" : "پیش‌نویس"}
              </span>
              <h2>{item.title}</h2>
              <p>
                {item.count.toLocaleString("fa")} سؤال ·{" "}
                {item.minutes.toLocaleString("fa")} دقیقه
              </p>
            </div>
            {staff ? (
              <RecordActions>
                <Link href={root + "/" + item.id}>مشاهدهٔ آزمون</Link>
                <DeleteButton
                  center={center}
                  resource="exams"
                  recordKey={item.id}
                />
              </RecordActions>
            ) : (
              <p>اطلاع از آزمون منتشرشده</p>
            )}
          </article>
        ))}
        {!data.items.length && (
          <div className="exam-empty">
            <h2>هنوز آزمونی در دسترس نیست</h2>
            <p>
              {staff
                ? "با انتخاب سؤال‌های بانک، اولین آزمون را بسازید."
                : "آزمون‌های منتشرشده برای گروه یا حساب شما در این قسمت دیده می‌شوند."}
            </p>
          </div>
        )}
      </div>
      <nav className="members-pagination" aria-label="صفحه‌بندی آزمون‌ها">
        {data.page > 1 ? (
          <Link href={href(data.page - 1)}>قبلی</Link>
        ) : (
          <span>قبلی</span>
        )}
        <span>
          صفحهٔ {data.page.toLocaleString("fa")} از {pages.toLocaleString("fa")}
        </span>
        {data.page < pages ? (
          <Link href={href(data.page + 1)}>بعدی</Link>
        ) : (
          <span>بعدی</span>
        )}
      </nav>
    </section>
  );
}
