import { SavedQuestionSharing } from "../../../../../../features/questions/Sharing";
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
          new Date(data.createdAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
        }
        back={{ href: root, label: "بانک سؤال" }}
      />
      <Link className="button secondary" href={root + "/" + id + "/print" + ("?version="+data.version)}>چاپ نسخهٔ ذخیره‌شدهٔ صورت سؤال</Link>
      <nav className="question-history" aria-label="نسخه‌های سؤال">
        <strong>تاریخچهٔ نسخه‌ها</strong>
        {(latest?.visibleVersions ?? data.visibleVersions ?? [data.version]).map((version) => (
          <Link
            key={version}
            href={root + "/" + id + "?version=" + version}
            aria-current={version === data.version ? "page" : undefined}
          >
            {version.toLocaleString("fa")}
          </Link>
        ))}
        {query.version && (
          <Link href={root + "/" + id}>باز کردن آخرین نسخهٔ دردسترس</Link>
        )}
      </nav>
      {data.canEdit&&query.version&&<SavedQuestionSharing key={id+":"+data.version} center={center} value={data}/>}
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
