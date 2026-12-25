import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../../features/identity/server";
import {
  examData,
  type ExamOptions,
} from "../../../../../../features/exams/server";
import { ExamEditor } from "../../../../../../features/exams/Editor";
import "../exams.css";
export default async function NewExam({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const [w, options] = await Promise.all([
    currentWorkspace(center),
    examData<ExamOptions>(center, "/audience"),
  ]);
  if (!w?.grants.includes("exams.design") || !options)
    return <p>اختیار طراحی آزمون ندارید.</p>;
  return (
    <section className="stack">
      <PageHeader
        title="ساخت آزمون"
        description="انتخاب سؤال، زمان‌بندی و تعیین مخاطب"
        back={{ href: "/workspace/" + center + "/exams", label: "آزمون‌ها" }}
      />
      <ExamEditor center={center} options={options} canAuthor={w.grants.includes("questions.design")} />
    </section>
  );
}
