import Link from "next/link";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import {
  questionData,
  type QuestionVersion,
} from "../../../../../../features/questions/server";
import { QuestionEditor } from "../../../../../../features/questions/Editor";
import { FormatKey } from "../../../../../../features/questions/formats/Key";
import { QuestionPreview } from "../../../../../../features/questions/Preview";
import "../questions.css";
export default async function Question({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  const { center, id } = await params,
    query = await searchParams,
    root = "/workspace/" + center + "/questions",
    path = "/" + encodeURIComponent(id);
  const data = await questionData<QuestionVersion>(
    center,
    path +
      (query.version ? "?version=" + encodeURIComponent(query.version) : ""),
  );
  if (!data) return <p>سؤال پیدا نشد یا اجازهٔ مشاهدهٔ آن را ندارید.</p>;
  const latest = query.version
    ? await questionData<QuestionVersion>(center, path)
    : data;
  return (
    <section className="stack">
      <PageHeader
        title="جزئیات سؤال"
        description={
          "نسخهٔ " +
          data.version.toLocaleString("fa") +
          " · " +
          new Date(data.createdAt).toLocaleString("fa-IR", {
            timeZone: "Asia/Tehran",
          })
        }
        back={{ href: root, label: "بانک سؤال" }}
      />
      <Link className="button secondary" href={root + "/" + id + "/print" + (query.version ? "?version=" + encodeURIComponent(query.version) : "")}>چاپ نسخهٔ ذخیره‌شدهٔ صورت سؤال</Link>
      <nav className="question-history" aria-label="نسخه‌های سؤال">
        <strong>تاریخچهٔ نسخه‌ها</strong>
        {Array.from({ length: latest?.version ?? data.version }, (_, i) => (
          <Link
            key={i}
            href={root + "/" + id + "?version=" + (i + 1)}
            aria-current={i + 1 === data.version ? "page" : undefined}
          >
            {(i + 1).toLocaleString("fa")}
          </Link>
        ))}
        {query.version && (
          <Link href={root + "/" + id}>باز کردن آخرین نسخه</Link>
        )}
      </nav>
      {data.canEdit && !query.version ? (
        <QuestionEditor key={id} center={center} initial={data} />
      ) : (
        <div className="question-read">
          <QuestionPreview content={data.content} center={center} />
          <FormatKey value={data} />
          <section className="card stack">
            <h2>{data.content.subject}</h2>
            <p>مهارت {data.content.skill}</p>
            <p>مؤلف {data.author}</p>
            {!data.structuredKey && data.key !== undefined && (
              <p>گزینهٔ صحیح {(data.key + 1).toLocaleString("fa")}</p>
            )}
            {data.content.source && <p>منبع {data.content.source}</p>}
          </section>
        </div>
      )}
    </section>
  );
}
