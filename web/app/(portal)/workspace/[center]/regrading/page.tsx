import type { components } from "../../../../../features/identity/schema";
import { candidateData } from "../../../../../features/attempts/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordList } from "../../../../../features/workspace/RecordList";
import { RecordRow, RecordStatus, RecordOpen } from "../../../../../features/workspace/RecordRow";
import "../../../../../features/marking/marking.css";
export const metadata = { title: "اصلاح کلید و بازتصحیح | آرزو" };
export default async function Regrading({ params, searchParams }: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { center } = await params;
  const query = await searchParams;
  const root = `/workspace/${encodeURIComponent(center)}/regrading`;
  const data = await candidateData<components["schemas"]["RegradeCatalog"]>(center, "/regrading?" + new URLSearchParams(query));
  if (!data) return <p>برای بازتصحیح، هر دو اختیار «بازتصحیح نتایج» و «مشاهدهٔ کلید» لازم است.</p>;
  return <section className="stack record-directory-page regrade-directory">
    <PageHeader title="اصلاح کلید و بازتصحیح" description="پیش‌نمایش اثر تغییر کلید، تأیید مستقل و حفظ کارنامه‌های منتشرشده" />
    <RecordList key={data.page} title="آزمون‌های قابل بازتصحیح" total={data.total} page={data.page} pageSize={data.pageSize}
      search columns={["آزمون", "پاسخ‌برگ تحویل‌شده", "کلید فعلی", "عملیات"]}
      items={data.items.map((item) => ({ id: item.examId, searchText: [item.title, "نسخهٔ", item.keyVersion, "پاسخ‌برگ", item.submitted].join(" "),
        content: <RecordRow title={item.title} href={root + "/" + item.examId}
          details={[{ label: "تعداد پاسخ‌برگ", value: item.submitted.toLocaleString("fa") }]}
          status={<RecordStatus tone="info">نسخهٔ {item.keyVersion.toLocaleString("fa")}</RecordStatus>}
          actions={<RecordOpen href={root + "/" + item.examId} label={"بررسی کلید و اثر تغییر در " + item.title}>بررسی کلید</RecordOpen>}
        />
      }))}
      emptyTitle="آزمونی برای اصلاح کلید وجود ندارد"
      emptyDescription="آزمون‌های منتشرشده با دسترسی بازتصحیح در این فهرست قرار می‌گیرند."
      footer={<PageLinks page={data.page} total={data.total} size={data.pageSize} label="صفحه‌بندی آزمون‌های بازتصحیح" href={(page) => root + "?page=" + page} />}
    />
  </section>;
}
