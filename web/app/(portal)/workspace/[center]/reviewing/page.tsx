import Link from "next/link";
import { candidateData } from "../../../../../features/attempts/server";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import type { components } from "../../../../../features/identity/schema";
import "../../../../../features/marking/marking.css";
export const metadata = { title: "بازبینی و اعتراض | آرزو" };
const labels: Record<string, string> = {
  requested: "در انتظار ارزیاب دوم",
  conflict: "در انتظار حل اختلاف",
  confirmed: "تأیید نمرهٔ اولیه",
  resolved: "اختلاف حل شد",
  open: "در انتظار بررسی اعتراض",
  closed: "اعتراض پاسخ داده شد",
};
export default async function Queue({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { center } = await params,
    query = await searchParams,
    root = `/workspace/${encodeURIComponent(center)}/reviewing`,
    data = await candidateData<components["schemas"]["ReviewQueue"]>(
      center,
      "/reviewing?" + new URLSearchParams(query),
    );
  if (!data) return <p>اختیار بازبینی مستقل و بررسی اعتراض را ندارید.</p>;
  return (
    <section className="stack">
      <h1>بازبینی و اعتراض</h1>
      <p>صف بی‌نام · {data.total.toLocaleString("fa")} مورد</p>
      <div className="exam-list">
        {data.items.map((v) => (
          <article key={v.kind + v.id}>
            <div>
              <h2>{v.title}</h2>
              <p>{v.prompt}</p>
              <p>
                {v.kind === "review" ? "بازبینی دوم" : "اعتراض هنرجو"} ·{" "}
                {labels[v.state]}
              </p>
            </div>
            <Link href={`${root}/${v.kind}/${v.id}`}>بررسی مورد</Link>
          </article>
        ))}
      </div>
      {!data.items.length && <p>درخواستی برای بررسی وجود ندارد.</p>}
      <PageLinks
        page={data.page}
        total={data.total}
        size={data.pageSize}
        label="صفحه‌بندی بازبینی و اعتراض"
        href={(page) => root + "?page=" + page}
      />
    </section>
  );
}
