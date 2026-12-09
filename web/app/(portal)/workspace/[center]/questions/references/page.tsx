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
    <section className="stack">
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
        <div className="question-reference-list">
          {data.items.map((r) => (
            <article className="question-format-row" key={r.id}>
              <h2>{r.title}</h2>
              <p>
                نسخهٔ {r.version.toLocaleString("fa")} · {r.author}
              </p>
              <div className="question-reference-actions">
                <Link href={root + "/" + r.id}>باز کردن مرجع</Link>
                <DeleteButton
                  center={center}
                  resource="question-references"
                  recordKey={r.id}
                />
              </div>
            </article>
          ))}
          {!data.items.length && <p>مرجعی با این جست‌وجو پیدا نشد.</p>}
        </div>
        <PageLinks
          page={data.page}
          total={data.total}
          size={data.pageSize}
          label="صفحه‌بندی مرجع‌ها"
          href={(page) =>
            root +
            "?" +
            new URLSearchParams({ q: q.q || "", page: String(page) })
          }
        />
      </ListPanel>
    </section>
  );
}
