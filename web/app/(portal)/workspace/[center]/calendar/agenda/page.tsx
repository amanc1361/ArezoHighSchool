import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { Agenda } from "../../../../../../features/publications/Agenda";
import "../weekly/weekly.css";
import "../publications/publications.css";
export default async function MyAgenda({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("calendar.publications.mine"))
    return <p>اختیار مشاهدهٔ برنامهٔ منتشرشدهٔ خود را ندارید.</p>;
  return (
    <section className="planning-page weekly-page">
      <PageHeader
        title="برنامهٔ منتشرشدهٔ من"
        description="جلسات قطعیِ مرتبط با حساب شما و تغییر وضعیت لغو آن‌ها"
      />
      <Agenda center={center} />
    </section>
  );
}
