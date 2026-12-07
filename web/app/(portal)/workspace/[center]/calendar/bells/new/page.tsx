import Link from "next/link";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { BellEditor } from "../../../../../../../features/timetable/Editor";
import { bellData } from "../../../../../../../features/timetable/server";
import type {
  BellChoice,
  Page,
} from "../../../../../../../features/timetable/types";
import "../bells.css";
export default async function New({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("calendar.bells.manage"))
    return <p>اختیار تعریف ساعت‌بندی را ندارید.</p>;
  const year = q.year
    ? (
        await bellData<Page<BellChoice>>(
          center,
          "/years?yearId=" + encodeURIComponent(q.year),
        )
      )?.items[0]
    : null;
  if (!year?.active) return <p>یک سال فعال انتخاب کنید.</p>;
  return (
    <section className="planning-page bell-page">
      <Link
        className="bell-back"
        href={"/workspace/" + center + "/calendar/bells?year=" + year.id}
      >
        ← فهرست ساعت‌بندی‌ها
      </Link>
      <PageHeader
        title="تعریف ساعت‌بندی مدرسه"
        description="روزها و زنگ‌ها را تنظیم کنید و نتیجه را در پیش‌نمایش هفتگی ببینید."
      />
      <BellEditor center={center} year={year} canEdit />
    </section>
  );
}
