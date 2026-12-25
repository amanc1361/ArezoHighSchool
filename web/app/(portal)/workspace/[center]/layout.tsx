import "../../../../features/exam-flow/flow.css";
import { PrintBrandProvider } from "../../../../features/printing/PrintBrand";
import { printBrand } from "../../../../features/printing/brand-server";
import "../../../../components/overlays/dialogs.css";
import { DeletionProvider } from "../../../../features/deletion/DeleteButton";
import "../../../../features/deletion/deletion.css";
import Link from "next/link";
import { MobileNavigation } from "../../../../features/workspace/MobileNavigation";
import { currentWorkspace } from "../../../../features/identity/server";
import {
  Navigation,
} from "../../../../features/workspace/Navigation";
import { ListNavigation } from "../../../../features/workspace/ListNavigation";
import { Logout } from "../../../../features/identity/Logout";
import { NavIcon } from "../../../../features/workspace/NavIcon";
import { workspaceEntries } from "../../../../features/workspace/entries";
import "./workspace.css";
import "../../../../features/workspace/sidebar.css";
import "../../../../features/workspace/workspace-ui.css";
import "../../../../features/workspace/portal-design.css";
import "../../../../features/printing/printing.css";
export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const w = await currentWorkspace(center);
  if (!w) return children;
  const items = workspaceEntries(center, w);
  const branding=await printBrand(center,w.center.title);
  return (
    <PrintBrandProvider value={branding}><DeletionProvider permissions={w.grants}>
      <ListNavigation key={center + w.name + w.role} root={"/workspace/" + encodeURIComponent(center)}>
      <div className="workspace-shell">
        <aside className="workspace-sidebar">
          <Link href="/" className="workspace-brand">
            <img src="/assets/logo.webp" alt="آرزو" />
            <span>
              آرزو<small>سامانهٔ آموزش هنر</small>
            </span>
          </Link>
          <nav aria-label="سامانه">
            <Navigation items={items} />
          </nav>
          <div className="workspace-side-end">
            <Link href={"/workspace/" + encodeURIComponent(center) + "/account"}><NavIcon name="key" />تغییر رمز عبور</Link>
            <Link href="/"><NavIcon name="external" />بازگشت به سایت</Link>
            <Link href="/login"><NavIcon name="center" />انتخاب مرکز دیگر</Link>
            <Logout icon={<NavIcon name="logout" />} />
          </div>
        </aside>
        <div className="workspace-body">
          <div className="workspace-topbar">
            <div className="workspace-center">
              <img
                src={center === "academy" ? "/assets/brands/mahour-symbol.svg" : "/assets/brands/arezo-symbol.svg"}
                alt=""
              />
              <strong>{w.center.title}</strong>
            </div>
            <div className="workspace-account">
              <span className="workspace-account-avatar" aria-hidden>
                {w.name.charAt(0)}
              </span>
              <div>
                <strong>{w.name}</strong>
                <small>{w.roleTitle}</small>
              </div>
            </div>
          </div>
          {children}
        </div>
        <nav className="workspace-mobile" aria-label="دسترسی سریع">
          <MobileNavigation items={items} role={w.role} />
        </nav>
      </div>
      </ListNavigation>
    </DeletionProvider></PrintBrandProvider>
  );
}
