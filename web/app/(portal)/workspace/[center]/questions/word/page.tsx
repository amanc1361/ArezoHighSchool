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
    <section className="stack">
      <PageHeader
        title="ورود و خروج Word"
        description="بازبینی فایل و دریافت نسخهٔ دانش‌آموز، کلید و راهنمای تصحیح"
        back={{ href: `/workspace/${center}/questions`, label: "بانک سؤال" }}
      />
      <WordExchange
        center={center}
        canDesign={w.grants.includes("questions.design")}
      />
    </section>
  );
}
