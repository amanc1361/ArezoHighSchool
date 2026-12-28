import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { WordExchange } from "../../../../../../features/questions/WordExchange";
import "../questions.css";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params,
    w = await currentWorkspace(center);
  if (
    !w?.grants.some((g) => g === "questions.view" || g === "questions.design")
  )
    return <p>اختیار بانک سؤال را ندارید.</p>;
  return (
    <section className="stack question-word-page">
      <PageHeader
        title="ورود سؤال از متن و Word"
        description="استخراج و بازبینی سؤال و کلید، سپس ثبت در بانک سؤال"
        back={{ href: `/workspace/${center}/questions`, label: "بانک سؤال" }}
      />
      <WordExchange
        center={center}
        canDesign={w.grants.includes("questions.design")}
      />
    </section>
  );
}
