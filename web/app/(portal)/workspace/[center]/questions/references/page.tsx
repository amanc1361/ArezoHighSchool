import { RecordList } from "../../../../../../features/workspace/RecordList";
import { RecordRow, RecordStatus, RecordOpen } from "../../../../../../features/workspace/RecordRow";
import Link from "next/link";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { ListToolbar } from "../../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../../features/workspace/ListPanel";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
import { DeleteButton } from "../../../../../../features/deletion/DeleteButton";
import { questionData } from "../../../../../../features/questions/server";
import { currentWorkspace } from "../../../../../../features/identity/server";
import type { components } from "../../../../../../features/identity/schema";
import "../questions.css";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    root = `/workspace/${encodeURIComponent(center)}/questions/references`;
  const [w, data] = await Promise.all([
    currentWorkspace(center),
    questionData<components["schemas"]["QuestionReferencePage"]>(
      center,
      "/references?" + new URLSearchParams(q),
    ),
  ]);
  if (!data) return <p>اختیار مشاهدهٔ مرجع‌ها را ندارید.</p>;
  return (
    <section className="stack question-references">
      <PageHeader
        title="مرجع‌های مشترک سؤال"
        description="یک متن یا تصویر، قابل استفاده در چند سؤال با نسخهٔ ثابت"
        back={{ href: `/workspace/${center}/questions`, label: "بانک سؤال" }}
      />
      <ListPanel>
        <ListToolbar
          actions={
            w?.grants.includes("questions.design") ? (
              <Link className="button" href={root + "/new"}>
                ساخت مرجع مشترک
              </Link>
            ) : undefined
          }
        >
          <form role="search" action={root}>
            <label>
              جست‌وجوی مرجع
              <input aria-label="جست‌وجوی مرجع" name="q" defaultValue={q.q} />
            </label>
            <button type="submit">جست‌وجو</button>
          </form>
        </ListToolbar>
        <RecordList key={data.page + (q.q || "")} title="مرجع‌های مشترک" total={data.total} page={data.page} pageSize={data.pageSize}
          columns={["عنوان مرجع", "تألیف", "نسخه", "عملیات"]}
          items={data.items.map((r) => ({ id: r.id, searchText: r.title + " " + r.author,
            content: <RecordRow title={r.title} href={root + "/" + r.id}
              details={[{ label: "نویسنده", value: r.author }]}
              status={<RecordStatus tone="info">نسخهٔ {r.version.toLocaleString("fa")}</RecordStatus>}
              actions={<><RecordOpen href={root + "/" + r.id} label={"بازکردن مرجع " + r.title}>بازکردن مرجع</RecordOpen><DeleteButton center={center} resource="question-references" recordKey={r.id} recordTitle={r.title} /></>}
            />
          }))}
          emptyTitle="مرجعی با این جست‌وجو پیدا نشد"
          emptyDescription="عنوان دیگری را جست‌وجو کنید یا یک مرجع مشترک بسازید."
          footer={<PageLinks
          page={data.page}
          total={data.total}
          size={data.pageSize}
          label="صفحه‌بندی مرجع‌ها"
          href={(page) =>
            root +
            "?" +
            new URLSearchParams({ q: q.q || "", page: String(page) })
          }
        />}
        />
      </ListPanel>
    </section>
  );
}
