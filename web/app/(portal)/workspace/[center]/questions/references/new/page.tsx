import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { ReferenceEditor } from "../../../../../../../features/questions/ReferenceEditor";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import "../../questions.css";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("questions.design"))
    return <p>اختیار ساخت مرجع ندارید.</p>;
  return (
    <section className="stack">
      <PageHeader
        title="ساخت مرجع مشترک"
        description="متن، تصویر یا هر دو؛ بدون کلید و راهنمای تصحیح"
        back={{
          href: `/workspace/${center}/questions/references`,
          label: "مرجع‌ها",
        }}
      />
      <ReferenceEditor center={center} />
    </section>
  );
}
