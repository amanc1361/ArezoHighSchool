import Link from "next/link";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { sessionData } from "../../../../../../../features/sessions/server";
import { SessionEditor } from "../../../../../../../features/sessions/Editor";
import type {
  Choice,
  Page,
} from "../../../../../../../features/sessions/types";
import "../sessions.css";
export default async function NewSession({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("calendar.drafts.manage"))
    return <p>اختیار ایجاد پیش‌نویس جلسه را ندارید.</p>;
  const years = await sessionData<Page<Choice>>(
      center,
      "/options?" +
        new URLSearchParams({ kind: "years", yearId: q.year || "" }),
    ),
    year = years?.items[0],
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/sessions";
  if (!year || !year.active)
    return (
      <div className="planning-empty">
        <h2>سال فعال را انتخاب کنید</h2>
        <Link href={root}>فهرست جلسات</Link>
      </div>
    );
  return (
    <section className="planning-page">
      <PageHeader
        title="پیش‌نویس جلسهٔ جدید"
        description="انتخاب ارائه، زمان و منابع و بررسی موانع"
        back={{ href: root + "?year=" + year.id, label: "فهرست جلسات" }}
      />
      <SessionEditor center={center} year={year} canManage />
    </section>
  );
}
