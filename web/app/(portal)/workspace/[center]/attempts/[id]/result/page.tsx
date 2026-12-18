import { PrintButton } from "../../../../../../../features/printing/PrintButton";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import Link from "next/link";
import { AppealPanel } from "../../../../../../../features/reviewing/AppealPanel";
import { candidateData } from "../../../../../../../features/attempts/server";
import { ReportTable } from "../../../../../../../features/marking/Report";
import type { components } from "../../../../../../../features/identity/schema";
import "../../../../../../../features/marking/marking.css";
export const metadata = { title: "کارنامهٔ آزمون | آرزو" };
export default async function Result({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  const { center, id } = await params,
    { version } = await searchParams,
    root = `/workspace/${encodeURIComponent(center)}/attempts/${encodeURIComponent(id)}`,
    data = await candidateData<components["schemas"]["CandidateResult"]>(
      center,
      "/attempts/" +
        encodeURIComponent(id) +
        "/result" +
        (version ? "?version=" + encodeURIComponent(version) : ""),
    );
  const workspace=await currentWorkspace(center);
  if (!data) return <p>نتیجه پیدا نشد یا دسترسی آن را ندارید.</p>;
  return (
    <article className="marking-card stack">
      <h1>{data.report?.title ?? "کارنامهٔ آزمون"}</h1>
      {data.available && data.report ? (
        <>
          <PrintButton key={id+":"+data.report.version} label="چاپ کارنامه / ذخیرهٔ PDF" />
          <ReportTable value={data.report} studentName={workspace?.name} centerTitle={workspace?.center.title} />
          <p>
            منتشرشده در{" "}
            {new Intl.DateTimeFormat("fa-IR", {
              timeZone: "Asia/Tehran",
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(data.report.publishedAt))}
          </p>
          <nav className="marking-task-tabs" aria-label="نسخه‌های کارنامه">
            {data.versions.map((v) => (
              <Link
                key={v}
                href={root + "/result?version=" + v}
                aria-current={data.report?.version === v ? "page" : undefined}
              >
                نسخهٔ {v.toLocaleString("fa")}
              </Link>
            ))}
          </nav>
          <AppealPanel
            key={
              data.report.version +
              ":" +
              data.appeals.map((a) => a.id + ":" + a.revision).join("-")
            }
            center={center}
            attempt={id}
            report={data.report}
            versions={data.versions}
            initial={data.appeals}
          />
        </>
      ) : (
        <p>
          کارنامه هنوز منتشر نشده است. پس از تکمیل تصحیح و رسیدن زمان انتشار،
          نتیجه در این صفحه نمایش داده می‌شود.
        </p>
      )}
      <Link href={root}>بازگشت به رسید تحویل</Link>
    </article>
  );
}
