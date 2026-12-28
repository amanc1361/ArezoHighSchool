import { currentWorkspace } from "../../../../../features/identity/server";
import { SharedFiles } from "../../../../../features/shared-files/SharedFiles";

export default async function SharedFilesPage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (!workspace?.grants.includes("files.view"))
    return <p>به فایل‌های آموزشی این مرکز دسترسی ندارید.</p>;
  return <SharedFiles key={center} center={center} />;
}
