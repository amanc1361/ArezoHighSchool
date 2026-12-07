import { currentWorkspace } from "../../../../../../features/identity/server";
import { ReportPrintScreen } from "../../../../../../features/reports/ReportPrintScreen";
import { parsePrintRequest } from "../../../../../../features/reports/print-source";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { center } = await params,
    request = parsePrintRequest(await searchParams),
    workspace = await currentWorkspace(center);
  if (!workspace) return <p>برای مشاهدهٔ خروجی ابتدا وارد مرکز شوید.</p>;
  if (!request)
    return (
      <p>تنظیمات خروجی معتبر نیست؛ پیش‌نمایش چاپ را از صفحهٔ گزارش باز کنید.</p>
    );
  return (
    <ReportPrintScreen
      key={JSON.stringify(request)}
      center={center}
      centerTitle={workspace.center.title}
      request={request}
    />
  );
}
