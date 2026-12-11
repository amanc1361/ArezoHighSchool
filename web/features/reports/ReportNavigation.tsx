import Link from "next/link";
export function ReportNavigation({
  center,
  active,
}: {
  center: string;
  active: "individual" | "overview" | "learning" | "insights";
}) {
  const root = `/workspace/${encodeURIComponent(center)}/reports`;
  return (
    <nav className="report-navigation" aria-label="گزارش‌های آموزشی">
<Link href={root+"/insights"} aria-current={active==="insights"?"page":undefined}>نمودارهای آموزشی</Link>
      <Link
        href={root}
        aria-current={active === "individual" ? "page" : undefined}
      >
        گزارش فردی هنرجو
      </Link>
      <Link
        href={root + "/overview"}
        aria-current={active === "overview" ? "page" : undefined}
      >
        نمای تجمیعی حضور
      </Link>
      <Link
        href={root + "/learning-overview"}
        aria-current={active === "learning" ? "page" : undefined}
      >
        نمای تکالیف و نتایج
      </Link>
    </nav>
  );
}
