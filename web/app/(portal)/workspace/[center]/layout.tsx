import "../../../../components/overlays/dialogs.css";
import { DeletionProvider } from "../../../../features/deletion/DeleteButton";
import "../../../../features/deletion/deletion.css";
import Link from "next/link";
import { MobileNavigation } from "../../../../features/workspace/MobileNavigation";
import { currentWorkspace } from "../../../../features/identity/server";
import {
  Navigation,
  type Entry,
} from "../../../../features/workspace/Navigation";
import { Logout } from "../../../../features/identity/Logout";
import "./workspace.css";
import "../../../../features/workspace/sidebar.css";
import "../../../../features/workspace/workspace-ui.css";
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
    items.push({
      href: base + "/members",
      group: "کاربران و دسترسی‌ها",
      title: "کاربران و دسترسی",
    });
  if (w.grants.includes("groups.manage") && w.candidateGroups)
    items.push({
      href: base + "/groups",
      group: "سنجش و آزمون",
      title: "گروه‌های داوطلبان",
    });
  if (
    w.grants.includes("education.view") ||
    w.grants.includes("education.manage")
  )
    items.push({
      href: base + "/education",
      group: "آموزش و برنامه‌ریزی",
      title: "ساختار آموزشی",
    });
  if (
    w.grants.includes("education.view") ||
    w.grants.includes("education.manage")
  )
    items.push({
      href: base + "/instructors",
      group: "آموزش و برنامه‌ریزی",
      title: "دبیران و ظرفیت تدریس",
    });
  if (
    w.grants.includes("education.view") ||
    w.grants.includes("education.manage")
  ) {
    items.push({
      href: base + "/resources",
      group: "آموزش و برنامه‌ریزی",
      title: "فضا و تجهیزات",
    });
    items.push({
      href: base + "/teaching",
      group: "آموزش و برنامه‌ریزی",
      title: "کلاس‌ها و ارائهٔ درس",
    });
  }
  if (
    w.grants.some((g) => g === "enrollment.view" || g === "enrollment.manage")
  )
    items.push({
      href: base + "/enrollment",
      group: "هنرجویان و خانواده",
      title: "ثبت‌نام و انتخاب واحد",
    });
  if (w.grants.some((g) => g === "guardians.view" || g === "guardians.manage"))
    items.push({
      href: base + "/guardians",
      group: "هنرجویان و خانواده",
      title: "اولیا و دسترسی خانواده",
    });
  if (w.hasFamilyLinks || w.role === "guardian")
    items.push({
      href: base + "/family",
      group: "هنرجویان و خانواده",
      title: "فرزندان من",
    });
  if (w.smsAdmin)
    items.push({
      href: base + "/sms",
      group: "مدیریت سامانه",
      title: "تنظیمات پیامک",
    });
  if (center === "school" && w.grants.includes("site.edit"))
    items.push({
      href: base + "/site",
      group: "مدیریت سامانه",
      title: "محتوای سایت",
    });
  if (
    w.grants.includes("questions.design") ||
    w.grants.includes("questions.view")
  )
    items.push({
      href: base + "/questions",
      group: "سنجش و آزمون",
      title: "بانک سؤال",
    });
  if (
    w.grants.includes("exams.design") ||
    w.grants.includes("exams.publish") ||
    w.role === "student"
  )
    items.push({
      href: base + "/exams",
      group: "سنجش و آزمون",
      title: w.role === "student" ? "آزمون‌های من" : "آزمون‌ها",
    });
  if (
    w.grants.some(
      (g) =>
        g === "calendar.constraints.view" ||
        g === "calendar.constraints.manage",
    )
  )
    items.push({
      href: base + "/calendar",
      title: "تعطیلات و مسدودی منابع",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    w.grants.some(
      (g) => g === "calendar.drafts.view" || g === "calendar.drafts.manage",
    )
  )
    items.push({
      href: base + "/calendar/sessions",
      title: "جلسات و برنامه‌ریزی",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    w.grants.some(
      (g) => g === "calendar.bells.view" || g === "calendar.bells.manage",
    )
  )
    items.push({
      href: base + "/calendar/bells",
      title: "روزها و زنگ‌های مدرسه",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    w.grants.some(
      (g) => g === "calendar.weekly.view" || g === "calendar.weekly.manage",
    )
  )
    items.push({
      href: base + "/calendar/weekly",
      title: "جدول هفتگی مدرسه",
      group: "آموزش و برنامه‌ریزی",
    });
  if (w.grants.includes("calendar.publications.mine"))
    items.push({
      href: base + "/calendar/agenda",
      title: "برنامهٔ منتشرشدهٔ من",
      group: "آموزش و برنامه‌ریزی",
    });
  if (w.grants.some((g) => g.startsWith("attendance.")))
    items.push({
      href: base + "/attendance",
      title: "اجرای جلسات و حضور و غیاب",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    w.grants.some((g) =>
      [
        "classroom.manage",
        "classroom.mine",
        "assignments.manage",
        "grades.edit",
        "grades.publish",
      ].includes(g),
    )
  )
    items.push({
      href: base + "/classroom",
      title: "میزکار درس‌ها",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    w.grants.some((g) =>
      ["reports.view", "reports.assigned", "reports.mine"].includes(g),
    )
  )
    items.push({
      href: base + "/reports",
      title: w.grants.some((g) =>
        ["reports.view", "reports.assigned"].includes(g),
      )
        ? "گزارش هنرجویان"
        : "گزارش آموزشی من",
      group: "هنرجویان و خانواده",
    });
  if (w.grants.some((g) => g.endsWith(".delete")))
    items.push({
      href: base + "/deletions",
      group: "مدیریت سامانه",
      title: "حذف و بازیابی اطلاعات",
    });
  return (
    <DeletionProvider permissions={w.grants}>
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
          <MobileNavigation items={items} />
          <details className="workspace-mobile-account">
            <summary>حساب</summary>
            <div>
              <Link href="/login">انتخاب مرکز دیگر</Link>
              <Link href="/">بازگشت به سایت</Link>
              <Logout />
            </div>
          </details>
        </nav>
      </div>
    </DeletionProvider>
  );
}
