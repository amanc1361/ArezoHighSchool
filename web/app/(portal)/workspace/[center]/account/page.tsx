import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { PasswordForm } from "../../../../../features/identity/PasswordForm";
import { currentWorkspace } from "../../../../../features/identity/server";

export default async function AccountPage({ params }: { params: Promise<{center:string}> }) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (!workspace) return <p>برای تغییر رمز، وارد مرکز شوید.</p>;
  return <section className="stack"><PageHeader title="حساب کاربری" description={workspace.name} /><PasswordForm center={center} /></section>;
}
