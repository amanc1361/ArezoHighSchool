import Link from "next/link";
import { currentWorkspace } from "../../../../features/identity/server";
import {
  Navigation,
  type Entry,
} from "../../../../features/workspace/Navigation";
import { Logout } from "../../../../features/identity/Logout";
import "./workspace.css";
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
  const base = "/workspace/" + encodeURIComponent(center);
  const items: Entry[] = [{ href: base, title: "پیشخوان" }];
  if (w.grants.includes("members.view"))
    items.push({ href: base + "/members", title: "کاربران و دسترسی" });
  if (w.grants.includes("groups.manage") && w.candidateGroups)
    items.push({ href: base + "/groups", title: "گروه‌های داوطلبان" });
  if (w.smsAdmin) items.push({ href: base + "/sms", title: "تنظیمات پیامک" });
  if(center==="school"&&w.grants.includes("site.edit"))items.push({href:base+"/site",title:"محتوای سایت"});
 return (
    <div className="workspace-shell">
      <aside className="workspace-sidebar">
        <Link href="/" className="workspace-brand">
          <img src="/assets/logo.webp" alt="آرزو" />
          <span>
            هنرستان آرزو<small>سامانهٔ آموزشی</small>
          </span>
        </Link>
        <nav aria-label="سامانه">
          <Navigation items={items} />
        </nav>
        <div className="workspace-side-end">
          <Link href="/">بازگشت به سایت</Link>
          <Link href="/login">انتخاب مرکز دیگر</Link>
          <Logout />
        </div>
      </aside>
      <div className="workspace-body">
        <div className="workspace-topbar">
          <div className="workspace-center">
            <img src="/assets/logo.webp" alt="" />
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
        <Navigation items={items} />
        <Link href="/">سایت</Link>
      </nav>
    </div>
  );
}
