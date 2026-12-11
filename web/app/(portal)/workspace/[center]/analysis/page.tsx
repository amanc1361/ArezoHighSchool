import Link from "next/link";
import type { components } from "../../../../../features/identity/schema";
import { analysisData } from "../../../../../features/analysis/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import "../../../../../features/analysis/analysis.css";
export const metadata = { title: "تحلیل آزمون | آرزو" };
export default async function Analysis({ params, searchParams }: { params: Promise<{ center: string }>; searchParams: Promise<{ page?: string }> }) {
 const { center } = await params, query = await searchParams, root = `/workspace/${encodeURIComponent(center)}/analysis`;
 const { data, error } = await analysisData<components["schemas"]["AnalysisCatalog"]>(center, "?" + new URLSearchParams(query));
 return <section className="stack analysis"><PageHeader title="تحلیل آزمون" description="ارزیابی سؤال‌ها با دادهٔ ارائهٔ ثبت‌شده و کارنامه‌های منتشرشده" />
 <nav className="analysis-related"><Link href={`/workspace/${center}/reports/insights?source=exams`}>نمای نموداری مدرسه، رشته، کلاس و هنرجو</Link></nav>
 {error && <p role="alert">{error}</p>}
 {data && <><div className="exam-list">{data.items.map(item => <article key={item.id}><h2>{item.title}</h2><Link href={root + "/" + item.id} aria-label={"مشاهدهٔ تحلیل «" + item.title + "»"}>مشاهدهٔ تحلیل</Link></article>)}</div>
 {!data.items.length && <p>پس از انتشار اولین آزمون، تحلیل آن از اینجا در دسترس خواهد بود.</p>}
 <PageLinks page={data.page} total={data.total} size={20} label="صفحه‌بندی تحلیل آزمون‌ها" href={page => root + "?page=" + page} /></>}
 </section>;
}
