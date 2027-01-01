import "../../../../features/exam-flow/flow.css";
import { PrintBrandProvider } from "../../../../features/printing/PrintBrand";
import { printBrand } from "../../../../features/printing/brand-server";
import "../../../../components/overlays/dialogs.css";
import { DeletionProvider } from "../../../../features/deletion/DeleteButton";
import "../../../../features/deletion/deletion.css";
import Link from "next/link";
import { MobileNavigation } from "../../../../features/workspace/MobileNavigation";
import { MobileBackButton } from "../../../../features/workspace/MobileBackButton";
import { currentWorkspace } from "../../../../features/identity/server";
import {
  Navigation,
} from "../../../../features/workspace/Navigation";
import { ListNavigation } from "../../../../features/workspace/ListNavigation";
import { Logout } from "../../../../features/identity/Logout";
import { NavIcon } from "../../../../features/workspace/NavIcon";
import { workspaceEntries } from "../../../../features/workspace/entries";
import { CenterGuard } from "../../../../features/workspace/CenterGuard";
import "./workspace.css";
import "../../../../features/workspace/sidebar.css";
import "../../../../features/workspace/workspace-ui.css";
import "../../../../features/workspace/portal-design.css";
import "../../../../features/printing/printing.css";
import "../../../../features/reports/report-card.css";
import "../../../../features/workspace/today-design.css";
import "../../../../features/workspace/mobile-app.css";
import "../../../../features/workspace/mobile-v2.css";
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
      <div className="workspace-shell" data-center={center} data-density={w.density || "comfortable"}>
        <aside className="workspace-sidebar">
          <Link href={center === "academy" ? "/mahour" : "/"} className="workspace-brand">
            <img src={center === "academy" ? "/assets/brands/mahour-symbol.svg" : "/assets/logo.webp"} alt={center === "academy" ? "ماهور" : "آرزو"} />
            <span>
              {center === "academy" ? "ماهور" : "آرزو"}<small>{center === "academy" ? "آموزشگاه هنر" : "سامانهٔ آموزش هنر"}</small>
            </span>
          </Link>
          <nav aria-label="سامانه">
            <Navigation items={items} />
          </nav>
          <div className="workspace-side-end">
            <a href={"/workspace/" + encodeURIComponent(center) + "/account"}><NavIcon name="users" />پروفایل من</a>
            <a href={center === "academy" ? "/mahour" : "/"}><NavIcon name="external" />بازگشت به سایت</a>
            <a href="/login"><NavIcon name="center" />انتخاب مرکز دیگر</a>
            <Logout icon={<NavIcon name="logout" />} />
          </div>
        </aside>
        <div className="workspace-body">
          <div className="workspace-topbar">
            <MobileBackButton
              homeHref={"/workspace/" + encodeURIComponent(center)}
              topLevelHrefs={items.map((item) => item.href)}
            />
            <div className="workspace-center">
              <img
                src={center === "academy" ? "/assets/brands/mahour-symbol.svg" : "/assets/brands/arezo-symbol.svg"}
                alt=""
              />
              <strong>{w.center.title}</strong>
            </div>
            <a className="workspace-account" href={"/workspace/" + encodeURIComponent(center) + "/account"} aria-label={"پروفایل من: " + w.name}>
              <span className="workspace-account-avatar" aria-hidden>
                {w.hasAvatar ? (
                  <img src={"/api/centers/" + encodeURIComponent(center) + "/profile/avatar?v=" + w.avatarVersion} alt="" />
                ) : (
                  w.name.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join(" ")
                )}
              </span>
              <div>
                <strong>{w.name}</strong>
                <small>{w.roleTitle}</small>
              </div>
            </a>
            {items.some((item) => item.href.endsWith("/sms")) && (
              <Link className="workspace-bell" href={"/workspace/" + encodeURIComponent(center) + "/sms"} aria-label="پیام‌ها و اعلان‌ها">
                <NavIcon name="bell" />
              </Link>
            )}
          </div>
          <CenterGuard center={center}>{children}</CenterGuard>
        </div>
        <nav className="workspace-mobile" aria-label="دسترسی سریع">
          <MobileNavigation items={items} role={w.role} center={center} />
        </nav>
      </div>
      </ListNavigation>
    </DeletionProvider></PrintBrandProvider>
  );
}
