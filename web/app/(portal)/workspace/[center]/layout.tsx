import "../../../../features/workspace/workspace-layout.css";
import { PrintBrandProvider } from "../../../../features/printing/PrintBrand";
import { printBrand } from "../../../../features/printing/brand-server";
import { DeletionProvider } from "../../../../features/deletion/DeleteButton";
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
import { ViewTransition } from "react";
import Image from "next/image";
import { SoftReloadBoundary } from "../../../../features/workspace/SoftReload";
export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  // Print branding (public site content, cached) loads in parallel with the
  // workspace instead of waterfalling after it on every document load.
  const brandingPromise = printBrand(center, "");
  const w = await currentWorkspace(center);
  if (!w) return children;
  const items = workspaceEntries(center, w);
  const branding = await brandingPromise;
  if (!branding.title) branding.title = w.center.title;
  return (
    <PrintBrandProvider value={branding}><DeletionProvider permissions={w.grants}>
      <ListNavigation key={center + w.name + w.role} root={"/workspace/" + encodeURIComponent(center)}>
      <div className="workspace-shell" data-center={center} data-density={w.density || "comfortable"}>
        <aside className="workspace-sidebar">
          <Link href={center === "academy" ? "/mahour" : "/"} className="workspace-brand">
            <Image src={center === "academy" ? "/assets/brands/mahour-symbol.svg" : "/assets/logo.webp"} alt={center === "academy" ? "ماهور" : "آرزو"} width={96} height={48} sizes="96px" unoptimized={center === "academy"} priority />
            <span>
              {center === "academy" ? "ماهور" : "آرزو"}<small>{center === "academy" ? "آموزشگاه هنر" : "سامانهٔ آموزش هنر"}</small>
            </span>
          </Link>
          <nav aria-label="سامانه">
            <Navigation items={items} />
          </nav>
          <div className="workspace-side-end">
            <Link href={"/workspace/" + encodeURIComponent(center) + "/account"}><NavIcon name="users" />پروفایل من</Link>
            {/* Document navigation on purpose: leaving the panel and switching
                center must start from a fresh document/session state. */}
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
            <Link className="workspace-account" href={"/workspace/" + encodeURIComponent(center) + "/account"} aria-label={"پروفایل من: " + w.name}>
              <span className="workspace-account-avatar" aria-hidden>
                {w.hasAvatar ? (
                  // Authenticated avatar: plain img (the optimizer would fetch
                  // without the session cookie), sized to avoid layout shift.
                  <img src={"/api/centers/" + encodeURIComponent(center) + "/profile/avatar?v=" + w.avatarVersion} alt="" width={40} height={40} />
                ) : (
                  w.name.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join(" ")
                )}
              </span>
              <div>
                <strong>{w.name}</strong>
                <small>{w.roleTitle}</small>
              </div>
            </Link>
            {items.some((item) => item.href.endsWith("/sms")) && (
              <Link className="workspace-bell" href={"/workspace/" + encodeURIComponent(center) + "/sms"} aria-label="پیام‌ها و اعلان‌ها">
                <NavIcon name="bell" />
              </Link>
            )}
          </div>
          <CenterGuard center={center}>
            <ViewTransition enter="perf-page-in" exit="perf-page-out" default="none">
              <SoftReloadBoundary>{children}</SoftReloadBoundary>
            </ViewTransition>
          </CenterGuard>
        </div>
        <nav className="workspace-mobile" aria-label="دسترسی سریع">
          <MobileNavigation items={items} role={w.role} center={center} />
        </nav>
      </div>
      </ListNavigation>
    </DeletionProvider></PrintBrandProvider>
  );
}
