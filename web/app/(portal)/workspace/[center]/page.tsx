import "../../../../features/workspace/management.css";
import { NavIcon } from "../../../../features/workspace/NavIcon";
import { Suspense } from "react";
import { SchoolDay } from "../../../../features/workspace/SchoolDay";
import { SkeletonCards } from "../../../../features/workspace/Skeleton";
import Link from "next/link";
import { PageHeader } from "../../../../features/workspace/PageHeader";
import { workspaceShortcuts } from "../../../../features/workspace/shortcuts";
import { workspaceEntries } from "../../../../features/workspace/entries";
import { PhoneFlow } from "../../../../features/identity/PhoneFlow";
import { FeatureDecisions } from "../../../../features/identity/FeatureDecisions";
import { currentWorkspace } from "../../../../features/identity/server";

import { Today } from "../../../../features/workspace/Today";
import { LearnerToday } from "../../../../features/workspace/LearnerToday";
import { Directory } from "../../../../features/workspace/Directory";
import { AcademyOverview } from "../../../../features/workspace/AcademyOverview";
import "../../../../features/workspace/mahour-dashboard.css";

/* Quick-access card icon + one-line description per destination (no numbers:
   this page has no real counts to show). Keyed by the last two path segments
   first, then the last segment. */
const quickIcons: Record<string, string> = {
  reports: "bars", daily: "checked", members: "users", attendance: "attended",
  agenda: "calendar", tasks: "exam", exams: "exam", academy: "education",
  tuition: "card", classroom: "education", family: "students",
  availability: "clock", sms: "message", files: "folder",
  "online-class": "video", marking: "notebook", "exam-schedule": "calendar",
  backup: "backup", guardians: "students", enrollment: "checked",
  education: "book", instructors: "users", resources: "settings",
  teaching: "education", questions: "question", reviewing: "search",
  analysis: "chart", deletions: "trash", regrading: "exam", groups: "users",
  site: "site", "site/messages": "message", calendar: "calendar",
  "calendar/weekly": "dashboard", "calendar/sessions": "calendar",
  "calendar/bells": "bell", "calendar/agenda": "calendar",
  "attendance/daily": "checked",
};
const quickDescriptions: Record<string, string> = {
  members: "نقش‌ها و مجوزهای سامانه",
  reports: "نمره، حضور و روند پیشرفت",
  "calendar/agenda": "جلسه‌ها و کارهای امروز",
  agenda: "جلسه‌ها و کارهای امروز",
  "attendance/daily": "وضعیت حضور امروز در یک نگاه",
  daily: "وضعیت حضور امروز در یک نگاه",
  attendance: "ثبت و پیگیری حضور",
  academy: "دوره‌ها، کارآموزان و ثبت‌نام",
  tuition: "اقساط و ماندهٔ پرداخت",
  classroom: "جلسه‌ها، تکالیف و نمره‌ها",
  exams: "آزمون‌های پیش رو و نتیجه‌ها",
  family: "وضعیت و گزارش فرزندان",
  tasks: "کارهای پیش رو و موعدها",
  availability: "ساعت‌های آزاد تدریس",
  "online-class": "جلسه‌های زنده و ضبط‌ها",
  files: "جزوه‌ها و منابع اشتراکی",
  sms: "پیام‌ها و اطلاع‌رسانی‌ها",
  marking: "تصحیح پاسخ‌ها و کارنامه",
  "exam-schedule": "تاریخ و ساعت آزمون‌ها",
};
function quickKey(href: string) {
  const parts = href.split("/").filter(Boolean);
  return parts.slice(-2).join("/");
}
function quickIcon(href: string) {
  return quickIcons[quickKey(href)] ?? quickIcons[href.split("/").at(-1)!] ?? "education";
}
function quickDescription(href: string) {
  return quickDescriptions[quickKey(href)] ?? quickDescriptions[href.split("/").at(-1)!] ?? "ورود سریع به این بخش";
}

function welcomeText(href: string | undefined, hasFamilyLinks: boolean, academy = false) {
  switch (href?.split("/").at(-1)) {
    case "academy":
      return ["آموزشگاه ماهور", "دوره‌ها، کارآموزان، جلسات و شهریهٔ آموزشگاه را مدیریت کنید."];
    case "reports":
      return academy
        ? ["گزارش کارآموزان", "پیشرفت و عملکرد کارآموزان دوره‌ها را بررسی کنید."]
        : ["گزارش‌های مدرسه", "گزارش‌های آموزشی و عملکرد کلاس‌ها را بررسی کنید."];
    case "daily":
      return ["پیگیری حضور روزانه", "وضعیت ثبت حضور کلاس‌های امروز را بررسی کنید."];
    case "family":
      return hasFamilyLinks
        ? ["همراه مسیر یادگیری فرزندتان", "اطلاعات و گزارش‌های در دسترس هر فرزند را در میز کار خانواده ببینید."]
        : ["میز کار خانواده", "پس از فعال شدن ارتباط شما با هنرجو، اطلاعات او در بخش فرزندان من نمایش داده می‌شود."];
    case "tuition":
      return ["پیگیری شهریه", "صورتحساب‌ها، اقساط و ماندهٔ پرداخت را بررسی کنید."];
    case "tasks":
      return ["پیگیری کارها", "موعد هر کار را ببینید و وضعیت انجام آن را به‌روز کنید."];
    case "classroom":
      return academy
        ? ["دوره‌های من", "جلسات، تمرین‌ها و تحویل‌های هر دوره را دنبال کنید."]
        : ["میز کار آموزشی", "جلسات، تکالیف و نمره‌های هر درس را از میزکار همان درس دنبال کنید."];
    default:
      return ["دسترسی‌های شما", "برای شروع، یکی از بخش‌های در دسترس این مرکز را انتخاب کنید."];
  }
}

export default async function WorkspacePage({ params }: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (!workspace) return (
    <section className="card stack">
      <h1>ورود به مرکز لازم است</h1>
      <p>نشست یا دسترسی شما به این میز کار معتبر نیست.</p>
      <Link href="/login">بازگشت به انتخاب مرکز</Link>
    </section>
  );
  const entries = workspaceEntries(center, workspace).filter((item) => item.group);
  const academy = center === "academy";
  const shortcuts = workspaceShortcuts(entries, workspace.role, "/workspace/" + encodeURIComponent(center), center);
  const availability = entries.find((item) => item.href.endsWith("/availability"));
  const quick = availability ? [...shortcuts, availability] : shortcuts;

  const primary = quick[0] ?? entries.find((item) => !item.href.endsWith("/sms")) ?? entries[0];
  const welcome = welcomeText(primary?.href, workspace.hasFamilyLinks, academy);

  const management = ["admin", "deputy"].includes(workspace.role);
  const showSchoolDay = !academy && management && entries.some((item) => item.href.endsWith("/attendance/daily"));
  const showAcademyOverview = academy && entries.some((item) => item.href.endsWith("/academy"));
  const dailyStaff = !management && workspace.role !== "student" && workspace.role !== "guardian" && (entries.some((e) => e.href.endsWith("/attendance")) || entries.some((e) => e.href.endsWith("/classroom")));
  const dailyStudent = workspace.role === "student";
  return (
    <div className={management ? (academy ? "dashboard academy-home" : "dashboard school-home") : "dashboard"}>
      <PageHeader
        title={management ? (academy ? "امروز آموزشگاه ماهور در یک نگاه" : "امروز مدرسه در یک نگاه") : "سلام " + workspace.name.split(" ")[0]}
        description={(() => { const parts = new Intl.DateTimeFormat("fa-IR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran" }).formatToParts(new Date()); const get = (t: string) => parts.find((part) => part.type === t)?.value ?? ""; return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")} · ${workspace.center.title}`; })()}
      />
      {showAcademyOverview && <AcademyOverview />}
      {showSchoolDay && <Suspense fallback={<SkeletonCards label="در حال دریافت گزارش امروز مدرسه" />}>
        <SchoolDay center={center} deputy={workspace.role === "deputy"} />
      </Suspense>}
      {dailyStaff && <Today onlineClass={workspace.onlineClass} management={management} agenda={entries.some(e => e.href.endsWith("/calendar/agenda"))} center={center} attendance={entries.some((e) => e.href.endsWith("/attendance"))} classroom={entries.some((e) => e.href.endsWith("/classroom"))} />}
      {dailyStudent && <LearnerToday center={center} agenda={entries.some((e) => e.href.endsWith("/calendar/agenda"))} classroom={entries.some((e) => e.href.endsWith("/classroom"))} exams={entries.some((e) => e.href.endsWith("/exams"))} />}
      {!dailyStaff && !dailyStudent && !showSchoolDay && !showAcademyOverview && <section className="dashboard-welcome" aria-labelledby="dashboard-welcome-title">
        <div className="dashboard-welcome-copy">
          <h2 id="dashboard-welcome-title">{welcome[0]}</h2>
          <p>{welcome[1]}</p>
          {primary && <Link className="button" href={primary.href}>
            {"مشاهدهٔ " + primary.title}<span aria-hidden>←</span>
          </Link>}
        </div>
      </section>}
      {(dailyStaff || dailyStudent || showSchoolDay || showAcademyOverview ? quick.length > 0 : quick.length > 1) && <section className="school-quick quick-v2"><h2>دسترسی سریع</h2><nav className="dashboard-shortcuts quick-cards" aria-label="دسترسی‌های پرکاربرد">
        {quick.slice(dailyStaff || dailyStudent || showSchoolDay || showAcademyOverview ? 0 : 1).map((item) => <Link className="quick-card" href={item.href} key={item.href}>
          <i className="quick-tile" aria-hidden><NavIcon name={quickIcon(item.href)} /></i>
          <span className="quick-copy"><strong>{item.title}</strong><small>{quickDescription(item.href)}</small></span>
          <span className="quick-arrow" aria-hidden>←</span>
        </Link>)}
      </nav></section>}
      {entries.length > 0 && <Directory management={management} entries={entries} />}
      <FeatureDecisions items={workspace.features} />
      {!workspace.hasMobile && <PhoneFlow purpose="link" center={center} />}
    </div>
  );
}
