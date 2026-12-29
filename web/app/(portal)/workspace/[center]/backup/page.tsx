import { currentWorkspace } from "../../../../../features/identity/server";
import { Backup } from "../../../../../features/backup/Backup";

export default async function BackupPage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (!workspace?.grants.includes("system.backup"))
    return <p>پشتیبان‌گیری فقط برای مدیر سامانه است.</p>;
  return <Backup key={center} center={center} />;
}
