import Link from "next/link";
import { candidateData } from "../../../../../features/attempts/server";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import type { components } from "../../../../../features/identity/schema";
import "../../../../../features/marking/marking.css";
export const metadata = { title: "تصحیح و کارنامه | آرزو" };
export default async function Queue({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ page?: string; exam?: string }>;
}) {
  const { center } = await params,
    query = await searchParams,
    root = `/workspace/${encodeURIComponent(center)}/marking`,
    data = await candidateData<components["schemas"]["MarkingQueue"]>(
      center,
      "/marking?" + new URLSearchParams(query),
    );
  if (!data) return <p>اختیار تصحیح یا انتشار نتیجه را ندارید.</p>;
  return (
    <section className="stack">
      <h1>تصحیح و کارنامه</h1>
      <p>صف پاسخ‌برگ‌های بی‌نام · {data.total.toLocaleString("fa")} مورد</p>
      {query.exam && <Link href={root}>همهٔ آزمون‌ها</Link>}
      <div className="exam-list">
        {data.items.map((v, i) => (
          <article key={v.id}>
            <div>
              <h2>{v.title}</h2>
              <p>
                پاسخ‌برگ{" "}
                {(data.pageSize * (data.page - 1) + i + 1).toLocaleString("fa")}{" "}
                · کد {v.id.slice(0, 8)}
              </p>
              <p>
                {v.pending < 0
                  ? "آمادهٔ محاسبه و بررسی"
                  : v.pending > 0
                    ? `${v.pending.toLocaleString("fa")} سؤال در انتظار ارزیابی`
                    : "ارزیابی کامل"}{" "}
                · کارنامه{" "}
                {v.publishedVersion
                  ? "نسخهٔ " + v.publishedVersion.toLocaleString("fa")
                  : "منتشر نشده"}
              </p>
            </div>
            <Link href={root + "/" + v.id}>بررسی و ارزیابی</Link>
          </article>
        ))}
      </div>
      {!data.items.length && (
        <p>پاسخ‌برگ تحویل‌شده‌ای برای بررسی وجود ندارد.</p>
      )}
      <PageLinks
        page={data.page}
        total={data.total}
        size={data.pageSize}
        label="صفحه‌بندی صف تصحیح"
        href={(page) =>
          root +
          "?" +
          new URLSearchParams({
            ...(query.exam ? { exam: query.exam } : {}),
            page: String(page),
          })
        }
      />
    </section>
  );
}
