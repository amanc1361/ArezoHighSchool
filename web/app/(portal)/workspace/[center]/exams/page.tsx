import { ExamOverview } from "../../../../../features/exams/ExamOverview";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordList } from "../../../../../features/workspace/RecordList";
import { RecordRow, RecordStatus, RecordOpen } from "../../../../../features/workspace/RecordRow";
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
  const href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({ q: query.q || "", page: String(page) });
  return (
    <section className="exam-index">
      <div className="exam-index-heading">
        <PageHeader
          title={staff ? "مدیریت آزمون‌ها" : "آزمون‌های من"}
          description={staff ? data.total.toLocaleString("fa") + " آزمون" + (query.q ? " در نتایج جست‌وجو" : "") : "آزمون‌های پیش رو و نتیجه‌های منتشرشده"}
        />
        {staff && <div className="exam-index-actions">
          {w?.grants.some((g) => g === "answers.grade" || g === "results.publish") &&
            <Link className="exam-secondary" href={root.replace(/\/exams$/, "/marking")}>تصحیح و کارنامه</Link>}
          {w?.grants.includes("exams.design") && <Link className="button" href={root + "/new"}>ساخت آزمون</Link>}
        </div>}
      </div>
      {!staff && !query.q && data.items.find((item) => item.published) && (() => { const next = data.items.find((item) => item.published)!; return <div className="exam-hero">
        <span className="exam-hero-tag"><i />آزمون بعدی</span>
        <h2>{next.title}</h2>
        <p>{next.count.toLocaleString("fa")} سؤال · {next.minutes.toLocaleString("fa")} دقیقه</p>
        <div className="exam-hero-row">
          <div className="exam-hero-meta">آماده‌ای؟<span>زمان و شرایط آزمون را ببین</span></div>
          <Link className="exam-hero-button" href={root + "/" + next.id + "/participate"}>جزئیات آزمون</Link>
        </div>
      </div>; })()}
      <RecordList
        key={(query.q || "") + data.page}
        title={query.q ? `نتایج جست‌وجو برای «${query.q}»` : "فهرست آزمون‌ها"}
        total={data.total} page={data.page} pageSize={data.pageSize}
        filters={staff ? [{ value: "published", label: "منتشرشده" }, { value: "draft", label: "پیش‌نویس" }] : []}
        columns={["آزمون", "سؤال و زمان", "وضعیت", "عملیات"]}
        toolbar={<form className="exam-index-search" role="search" action={root}>
          <input id="exam-search" name="q" type="search" aria-label="جست‌وجو در همهٔ آزمون‌ها"
            defaultValue={query.q} placeholder="عنوان آزمون…" />
          <button type="submit">جست‌وجو</button>
          {query.q && <Link href={root}>پاک‌کردن جست‌وجو</Link>}
        </form>}
        items={data.items.map((item) => {
          const marking = item.published && !!w?.grants.some((g) => g === "answers.grade" || g === "results.publish");
          const detail = root + "/" + item.id + (staff ? "" : "/participate");
          return { id: item.id, filter: item.published ? "published" : "draft", searchText: item.title, content: <RecordRow title={item.title} href={detail}
            details={[{ label: "تعداد سؤال", value: item.count.toLocaleString("fa") }, { label: "زمان پاسخ‌گویی", value: item.minutes.toLocaleString("fa") + " دقیقه" }]}
            status={<RecordStatus tone={item.published ? "info" : "neutral"}>{item.published ? "منتشرشده" : "پیش‌نویس"}</RecordStatus>}
            extra={staff && <>
              <ExamOverview key={item.id} center={center} id={item.id} marking={marking} />
              {marking &&
              <Link className="exam-queue-link" href={root.replace(/\/exams$/, "/marking") + "?exam=" + encodeURIComponent(item.id)}>
                مشاهدهٔ پاسخ‌برگ‌ها و وضعیت تصحیح
              </Link>}
            </>}
            actions={<RecordActions><RecordOpen href={detail} label={(staff ? "مشاهدهٔ آزمون " : "ورود به آزمون ") + item.title}>{staff ? "مشاهدهٔ آزمون" : "ورود به آزمون"}</RecordOpen>{staff && <DeleteButton center={center} resource="exams" recordKey={item.id} recordTitle={item.title} />}</RecordActions>}
          /> };
        })}
        emptyTitle={query.q ? "آزمونی با این عنوان پیدا نشد" : "هنوز آزمونی در دسترس نیست"}
        emptyDescription={query.q ? "عبارت کوتاه‌تری را جست‌وجو کنید یا جست‌وجو را پاک کنید." : staff ? "برای شروع، «ساخت آزمون» را انتخاب کنید." : "آزمون‌های منتشرشده برای حساب شما در اینجا نمایش داده می‌شوند."}
        footer={<PageLinks page={data.page} total={data.total} size={data.pageSize} label="صفحه‌بندی آزمون‌ها" href={href} />}
      />
    </section>
  );
}
