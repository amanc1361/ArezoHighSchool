import { RecordList } from "../../../../../../features/workspace/RecordList";
import { RecordRow, RecordStatus, RecordOpen } from "../../../../../../features/workspace/RecordRow";
import { ListPanel } from "../../../../../../features/workspace/ListPanel";
import { ListToolbar } from "../../../../../../features/workspace/ListToolbar";
import { SectionHeader } from "../../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { YearSwitcher } from "../../../../../../features/instructors/YearSwitcher";
import { bellData } from "../../../../../../features/timetable/server";
import {
  date,
  type BellRecord,
  type BellChoice,
  type Page,
} from "../../../../../../features/timetable/types";
import { DeleteButton } from "../../../../../../features/deletion/DeleteButton";
import { RecordActions } from "../../../../../../features/deletion/RecordActions";
import "./bells.css";
export default async function Bells({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/bells";
  if (
    !w?.grants.some(
      (g) => g === "calendar.bells.view" || g === "calendar.bells.manage",
    )
  )
    return <p>اختیار مشاهدهٔ ساعت‌بندی مدرسه را ندارید.</p>;
  const years = await bellData<Page<BellChoice>>(
      center,
      "/years?" + new URLSearchParams({ yearId: q.year || "" }),
    ),
    year = years?.items[0],
    data = year
      ? await bellData<Page<BellRecord>>(
          center,
          "?" +
            new URLSearchParams({
              yearId: year.id,
              q: q.q || "",
              page: q.page || "1",
            }),
        )
      : null,
    manage = w.grants.includes("calendar.bells.manage"),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({
        year: year?.id || "",
        q: q.q || "",
        page: String(page),
      });
  return (
    <section className="planning-page bell-page">
      <PageHeader
        title="روزها و زنگ‌های مدرسه"
        description="تعریف شیفت، روزهای کاری، زنگ تدریس و استراحت برای برنامهٔ هفتگی"
      />
      <SectionHeader
        title="سال تحصیلی"
        description={
          <>
            ساعت‌بندی هر دوره را یک‌بار تعریف کنید؛ جدول برنامهٔ کلاس‌ها از همین
            الگو استفاده خواهد کرد.
          </>
        }
        actions={
          <YearSwitcher
            center={center}
            current={year}
            basePath="/calendar/bells"
            endpoint={
              "/api/centers/" +
              encodeURIComponent(center) +
              "/bell-patterns/years"
            }
          />
        }
      />
      {year ? (
        <>
          <ListPanel>
            <ListToolbar
              actions={
                <>
                  {manage && year.active && (
                    <Link
                      className="button"
                      href={root + "/new?year=" + year.id}
                    >
                      + تعریف ساعت‌بندی
                    </Link>
                  )}
                </>
              }
            >
              <form role="search">
                <input type="hidden" name="year" value={year.id} />
                <label>
                  جست‌وجوی ساعت‌بندی
                  <input
                    name="q"
                    defaultValue={q.q || ""}
                    placeholder="عنوان الگو"
                  />
                </label>
                <button>جست‌وجو</button>
                {q.q && <Link href={root + "?year=" + year.id}>پاک‌کردن</Link>}
              </form>
            </ListToolbar>
            {data?.items.length ? (
              <RecordList key={data.page + (q.q || "")} title="الگوهای ساعت‌بندی" total={data.total} page={data.page} pageSize={data.pageSize}
                columns={["الگو و بازهٔ اعتبار", "روزها و زنگ‌ها", "وضعیت", "عملیات"]}
                items={data.items.map((v) => ({ id: v.id, searchText: v.title,
                  content: <RecordRow title={v.title} href={root + "/" + v.id} description={date(v.startsOn) + " تا " + date(v.endsOn)}
                    details={[{ label: "شیفت", value: v.shifts.length.toLocaleString("fa") }, { label: "روز", value: new Set(v.slots.map((slot) => slot.weekday)).size.toLocaleString("fa") }, { label: "زنگ هفتگی", value: v.slots.filter((slot) => slot.kind === "teaching").length.toLocaleString("fa") }]}
                    status={<><RecordStatus tone={v.active ? "info" : "neutral"}>{v.active ? "فعال" : "غیرفعال"}</RecordStatus><small>نسخهٔ {v.revision.toLocaleString("fa")}</small></>}
                    actions={<RecordActions><RecordOpen href={root + "/" + v.id} label={"مشاهدهٔ ساعت‌بندی " + v.title}>{manage ? "مشاهده و ویرایش" : "مشاهدهٔ ساعت‌بندی"}</RecordOpen><DeleteButton center={center} resource="bell-patterns" recordKey={v.id} recordTitle={v.title} /></RecordActions>}
                  />
                }))}
              />
            ) : (
              <div className="bell-empty">
                <strong>
                  {q.q
                    ? "الگویی با این عنوان پیدا نشد."
                    : "ساعت‌بندی این سال هنوز تعریف نشده است."}
                </strong>
                <p>
                  ابتدا الگو را ایجاد و روزها، شیفت‌ها و زنگ‌ها را تنظیم کنید.
                </p>
              </div>
            )}
            {data && (
              <PageLinks
                page={data?.page || 1}
                total={data?.total || 0}
                size={data?.pageSize || 20}
                label="صفحه‌بندی ساعت‌بندی‌ها"
                href={(page) => href(page)}
              />
            )}
          </ListPanel>
        </>
      ) : (
        <div className="bell-empty">
          ابتدا سال و دورهٔ تحصیلی را در ساختار آموزشی تعریف کنید.
        </div>
      )}
    </section>
  );
}
