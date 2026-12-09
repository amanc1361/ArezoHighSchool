import Link from "next/link";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { ReferenceEditor } from "../../../../../../../features/questions/ReferenceEditor";
import { ReferencePreview } from "../../../../../../../features/questions/ReferencePreview";
import { questionData } from "../../../../../../../features/questions/server";
import type { components } from "../../../../../../../features/identity/schema";
import "../../questions.css";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  const { center, id } = await params,
    q = await searchParams,
    root = `/workspace/${center}/questions/references`,
    path = "/references/" + encodeURIComponent(id);
  const data = await questionData<
    components["schemas"]["QuestionReferenceRecord"]
  >(
    center,
    path + (q.version ? "?version=" + encodeURIComponent(q.version) : ""),
  );
  if (!data) return <p>مرجع پیدا نشد یا اختیار مشاهده ندارید.</p>;
  const latest = q.version
    ? await questionData<components["schemas"]["QuestionReferenceRecord"]>(
        center,
        path,
      )
    : data;
  return (
    <section className="stack">
      <PageHeader
        title={data.title}
        description={`نسخهٔ ${data.version.toLocaleString("fa")} · ${data.author}`}
        back={{ href: root, label: "مرجع‌ها" }}
      />
      <nav className="question-history" aria-label="نسخه‌های مرجع">
        {Array.from({ length: latest?.version || data.version }, (_, i) => (
          <Link
            key={i}
            href={root + "/" + id + "?version=" + (i + 1)}
            aria-current={i + 1 === data.version ? "page" : undefined}
          >
            {(i + 1).toLocaleString("fa")}
          </Link>
        ))}
        {q.version && <Link href={root + "/" + id}>آخرین نسخهٔ مرجع</Link>}
      </nav>
      {data.canEdit && !q.version ? (
        <ReferenceEditor key={id} center={center} initial={data} />
      ) : (
        <ReferencePreview value={data} center={center} />
      )}
    </section>
  );
}
