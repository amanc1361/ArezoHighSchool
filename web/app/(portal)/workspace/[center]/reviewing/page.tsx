import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { RecordList } from "../../../../../features/workspace/RecordList";
import { RecordRow, RecordStatus, RecordOpen } from "../../../../../features/workspace/RecordRow";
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
    <section className="stack record-directory-page reviewing-queue">
      <PageHeader title="بازبینی و اعتراض" description="درخواست‌های بی‌نام، بازبینی مستقل و پیگیری پاسخ اعتراض" />
      <RecordList key={data.page} title="درخواست‌های بازبینی" total={data.total} page={data.page} pageSize={data.pageSize}
        search filters={[{ value: "review", label: "بازبینی دوم" }, { value: "appeal", label: "اعتراض هنرجو" }]}
        columns={["آزمون و درخواست", "نوع درخواست", "وضعیت رسیدگی", "عملیات"]}
        items={data.items.map((v) => ({ id: v.kind + v.id, searchText: [v.title, v.prompt, labels[v.state], v.kind === "review" ? "بازبینی دوم" : "اعتراض هنرجو"].join(" "), filter: v.kind,
          content: <RecordRow title={v.title} href={`${root}/${v.kind}/${v.id}`}
            description={v.prompt ? <details><summary>متن درخواست / سؤال</summary><p>{v.prompt}</p></details> : undefined}
            details={[{ label: "درخواست", value: v.kind === "review" ? "بازبینی دوم" : "اعتراض هنرجو" }]}
            status={<RecordStatus tone={["confirmed", "resolved", "closed"].includes(v.state) ? "info" : "attention"}>{labels[v.state] || v.state}</RecordStatus>}
            actions={<RecordOpen href={`${root}/${v.kind}/${v.id}`} label={"بررسی درخواست " + v.title}>بررسی درخواست</RecordOpen>}
          />
        }))}
        emptyTitle="درخواستی برای بررسی وجود ندارد"
        emptyDescription="درخواست‌های بازبینی و اعتراض مجاز شما در این بخش قرار می‌گیرند."
        footer={<PageLinks
        page={data.page}
        total={data.total}
        size={data.pageSize}
        label="صفحه‌بندی بازبینی و اعتراض"
        href={(page) => root + "?page=" + page}
      />}
      />
    </section>
  );
}
