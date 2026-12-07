import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { QuestionEditor } from "../../../../../../features/questions/Editor";
import "../questions.css";
export default async function NewQuestion({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("questions.design"))
    return <p>اختیار تألیف سؤال ندارید.</p>;
  return (
    <section className="stack">
      <PageHeader
        title="تألیف سؤال تصویری"
        description="صورت سؤال، گزینه‌ها و مشخصات آموزشی"
        back={{
          href: "/workspace/" + center + "/questions",
          label: "بانک سؤال",
        }}
      />
      <QuestionEditor center={center} />
    </section>
  );
}
