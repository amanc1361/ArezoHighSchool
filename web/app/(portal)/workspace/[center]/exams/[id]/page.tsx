import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import {
  examData,
  type ExamPreview,
  type ExamOptions,
} from "../../../../../../features/exams/server";
import { ExamEditor } from "../../../../../../features/exams/Editor";
import { ExamPreview as Preview } from "../../../../../../features/exams/Preview";
import "../exams.css";
export default async function Exam({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params;
  const [data, options, workspace] = await Promise.all([
    examData<ExamPreview>(center, "/" + encodeURIComponent(id)),
    examData<ExamOptions>(center, "/audience"),
    currentWorkspace(center),
  ]);
  if (!data || !options)
    return <p>آزمون پیدا نشد یا اجازهٔ مدیریت آن را ندارید.</p>;
  return (
    <section className="exam-create">
      <PageHeader
        title={data.content.title}
        description={data.publishedAt ? "آزمون منتشرشده" : "پیش‌نویس آزمون"}
        back={{ href: "/workspace/" + center + "/exams", label: "آزمون‌ها" }}
      />
      {data.canEdit ? (
        <ExamEditor key={id} initial={data} center={center} options={options} canAuthor={!!workspace?.grants.includes("questions.design")} />
      ) : (
        <Preview value={data} center={center} />
      )}
    </section>
  );
}
