import Link from "next/link";
import { PageHeader } from "../../../../features/workspace/PageHeader";
import { NavIcon } from "../../../../features/workspace/NavIcon";
import { workspaceEntries } from "../../../../features/workspace/entries";
import { PhoneFlow } from "../../../../features/identity/PhoneFlow";
import { FeatureDecisions } from "../../../../features/identity/FeatureDecisions";
import { currentWorkspace } from "../../../../features/identity/server";

const icons: Record<string, string> = {
  "کاربران و دسترسی‌ها": "users",
  "آموزش و برنامه‌ریزی": "education",
  "هنرجویان و خانواده": "students",
  "سنجش و آزمون": "exam",
  "مدیریت سامانه": "settings",
};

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
  const groups = Array.from(new Set(entries.map((item) => item.group!)))
    .sort((a, b) => Number(entries.filter((item) => item.group === b).length > 6) - Number(entries.filter((item) => item.group === a).length > 6));
  const quickPaths = workspace.role === "guardian"
    ? ["/family"]
    : ["/classroom", "/calendar/agenda", "/calendar/weekly", "/exams", "/reports"];
  const quick = quickPaths.flatMap((path) => entries.filter((item) => item.href.endsWith(path))).slice(0, 3);

  return (
    <div className="dashboard">
      <PageHeader
        title={workspace.role === "admin" ? "پیشخوان مدیریت" : "میز کار " + workspace.roleTitle}
        description={"سلام " + workspace.name + "، به " + workspace.center.title + " خوش آمدید."}
      />
      <section className="dashboard-welcome" aria-labelledby="dashboard-welcome-title">
        <div className="dashboard-welcome-copy">
          <h2 id="dashboard-welcome-title">
            {workspace.role === "guardian" ? "همراه مسیر یادگیری فرزندتان" : "آموزش، با نگاهی روشن‌تر"}
          </h2>
          <p>{workspace.role === "guardian"
            ? "برنامه‌ها و گزارش‌های آموزشی فرزندتان را از میز کار خانواده دنبال کنید."
            : "کلاس‌ها، برنامهٔ درسی و آزمون‌ها؛ هر آنچه برای کار امروز نیاز دارید، در یک میز کار."}</p>
          {quick[0] && <Link className="button" href={quick[0].href}>
            {"مشاهدهٔ " + quick[0].title}<span aria-hidden>←</span>
          </Link>}
        </div>
        <div className="dashboard-art"><img src="/assets/art.webp" alt="نقاشی روستای زیر ماه" width="960" height="640" /></div>
      </section>
      {quick.length > 1 && <nav className="dashboard-shortcuts" aria-label="دسترسی‌های پرکاربرد">
        {quick.map((item) => <Link href={item.href} key={item.href}>
          <NavIcon name={icons[item.group!] || "education"} />
          <strong>{item.title}</strong><span aria-hidden>←</span>
        </Link>)}
      </nav>}
      {groups.length > 0 && <section className="dashboard-directory" aria-labelledby="dashboard-directory-title">
        <div className="dashboard-section-title"><h2 id="dashboard-directory-title">بخش‌های میز کار</h2><p>بر اساس دسترسی حساب شما</p></div>
        <div className="dashboard-groups">
          {groups.map((group) => <section className={"dashboard-group" + (entries.filter((item) => item.group === group).length > 6 ? " dashboard-group-wide" : "")} key={group}>
            <h3><NavIcon name={icons[group]} />{group}</h3>
            <div>{entries.filter((item) => item.group === group).map((item) =>
              <Link key={item.href} href={item.href}><span>{item.title}</span><span aria-hidden>←</span></Link>
            )}</div>
          </section>)}
        </div>
      </section>}
      <FeatureDecisions items={workspace.features} />
      {!workspace.hasMobile && <PhoneFlow purpose="link" center={center} />}
    </div>
  );
}
