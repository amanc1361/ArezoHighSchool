import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { RecordList } from "../../../../../features/workspace/RecordList";
import { RecordRow, RecordStatus, RecordOpen } from "../../../../../features/workspace/RecordRow";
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
    <section className="stack record-directory-page">
      <PageHeader title="تصحیح و صدور کارنامه" description="پاسخ‌برگ را باز کنید، نمره‌ها را ثبت کنید و پس از بررسی، کارنامه را صادر کنید." />
      {query.exam && <Link href={root}>نمایش همهٔ آزمون‌ها</Link>}
      <RecordList key={data.page + (query.exam || "")} title="صف تصحیح" total={data.total} page={data.page} pageSize={data.pageSize}
        search filters={[{ value: "unprepared", label: "شروع تصحیح" }, { value: "pending", label: "نمره‌های باقی‌مانده" }, { value: "ready", label: "نمره‌ها کامل" }]}
        columns={["آزمون و پاسخ‌برگ", "کارنامه", "ارزیابی", "عملیات"]}
        items={data.items.map((v, i) => ({ id: v.id, searchText: [v.title, v.id, data.pageSize * (data.page - 1) + i + 1, v.pending > 0 ? v.pending : "", v.pending < 0 ? "آمادهٔ محاسبه و بررسی" : v.pending > 0 ? "منتظر ارزیابی" : "ارزیابی کامل", v.publishedVersion ? "نسخهٔ " + v.publishedVersion : "هنوز منتشر نشده"].join(" "), filter: v.pending < 0 ? "unprepared" : v.pending === 0 ? "ready" : "pending",
          content: <RecordRow title={v.title} href={root + "/" + v.id}
            description={<>پاسخ‌برگ {(data.pageSize * (data.page - 1) + i + 1).toLocaleString("fa")} · کد <bdi>{v.id.slice(0, 8)}</bdi></>}
            details={[{ label: "نسخهٔ منتشرشده", value: v.publishedVersion ? v.publishedVersion.toLocaleString("fa") : "هنوز منتشر نشده" }]}
            status={<RecordStatus tone={v.pending === 0 ? "info" : "attention"}>{v.pending < 0 ? "آمادهٔ محاسبه و بررسی" : v.pending > 0 ? `${v.pending.toLocaleString("fa")} سؤال منتظر ارزیابی` : "ارزیابی کامل"}</RecordStatus>}
            actions={<RecordOpen href={root + "/" + v.id} label={"بررسی پاسخ‌برگ " + v.id.slice(0, 8) + "، " + v.title}>{v.pending<0?"شروع تصحیح":v.pending>0?"ادامهٔ تصحیح":v.publishedVersion?"بررسی کارنامه":"بررسی و صدور کارنامه"}</RecordOpen>}
          />
        }))}
        emptyTitle="پاسخ‌برگی برای بررسی وجود ندارد"
        emptyDescription="پاسخ‌برگ‌های تحویل‌شده در محدودهٔ دسترسی شما در این صف نمایش داده می‌شوند."
        footer={<PageLinks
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
      />}
      />
    </section>
  );
}
