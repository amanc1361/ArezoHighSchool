import Link from "next/link";
import type { components } from "../../../../../features/identity/schema";
import { analysisData } from "../../../../../features/analysis/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordList } from "../../../../../features/workspace/RecordList";
import { RecordRow, RecordOpen } from "../../../../../features/workspace/RecordRow";
import "../../../../../features/analysis/analysis.css";
export const metadata = { title: "تحلیل آزمون | آرزو" };
export default async function Analysis({ params, searchParams }: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { center } = await params;
  const query = await searchParams;
  const root = `/workspace/${encodeURIComponent(center)}/analysis`;
  const { data, error } = await analysisData<components["schemas"]["AnalysisCatalog"]>(center, "?" + new URLSearchParams(query));
  return <section className="stack analysis record-directory-page">
    <PageHeader title="تحلیل آزمون" description="ارزیابی سؤال‌ها با دادهٔ ارائهٔ ثبت‌شده و کارنامه‌های منتشرشده" />
    <nav className="analysis-related"><Link href={`/workspace/${encodeURIComponent(center)}/reports/insights?source=exams`}>نمای نموداری مدرسه، رشته، کلاس و هنرجو</Link></nav>
    {error && <p role="alert">{error}</p>}
    {data && <RecordList key={data.page} title="فهرست تحلیل آزمون‌ها" total={data.total} page={data.page} pageSize={20}
      search layout="simple" columns={["آزمون", "گزارش", "دسترسی", "عملیات"]}
      items={data.items.map((item) => ({ id: item.id, searchText: item.title,
        content: <RecordRow title={item.title} href={root + "/" + item.id}
          actions={<RecordOpen href={root + "/" + item.id} label={"مشاهدهٔ تحلیل " + item.title}>مشاهدهٔ تحلیل</RecordOpen>}
        />
      }))}
      emptyTitle="هنوز آزمونی برای تحلیل وجود ندارد"
      emptyDescription="پس از انتشار اولین آزمون، تحلیل آن از اینجا در دسترس خواهد بود."
      footer={<PageLinks page={data.page} total={data.total} size={20} label="صفحه‌بندی تحلیل آزمون‌ها" href={(page) => root + "?page=" + page} />}
    />}
  </section>;
}
