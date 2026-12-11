import Link from "next/link";
import type { components } from "../../../../../features/identity/schema";
import { candidateData } from "../../../../../features/attempts/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import "../../../../../features/marking/marking.css";
export const metadata = { title: "اصلاح کلید و بازتصحیح | آرزو" };
export default async function Regrading({ params, searchParams }: { params: Promise<{ center: string }>; searchParams: Promise<{ page?: string }> }) {
 const { center } = await params, query = await searchParams, root = `/workspace/${encodeURIComponent(center)}/regrading`;
 const data = await candidateData<components["schemas"]["RegradeCatalog"]>(center, "/regrading?" + new URLSearchParams(query));
 if (!data) return <p>برای بازتصحیح، هر دو اختیار «بازتصحیح نتایج» و «مشاهدهٔ کلید» لازم است.</p>;
 return <section className="stack"><PageHeader title="اصلاح کلید و بازتصحیح" description="پیش‌نمایش اثر تغییر کلید، تأیید مستقل و حفظ کارنامه‌های منتشرشده" />
  <div className="exam-list">{data.items.map((item) => <article key={item.examId}><div><h2>{item.title}</h2><p>نسخهٔ کلید {item.keyVersion.toLocaleString("fa")} · {item.submitted.toLocaleString("fa")} پاسخ‌برگ تحویل‌شده</p></div><Link href={root + "/" + item.examId}>بررسی کلید و اثر تغییر</Link></article>)}</div>
  {!data.items.length && <p>آزمون منتشرشده‌ای برای اصلاح کلید وجود ندارد.</p>}
  <PageLinks page={data.page} total={data.total} size={data.pageSize} label="صفحه‌بندی آزمون‌های بازتصحیح" href={(page) => root + "?page=" + page} />
 </section>;
}
