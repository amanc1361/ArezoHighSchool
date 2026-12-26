import { RecordList } from "../../../../../../features/workspace/RecordList";
import { RecordRow, RecordOpen } from "../../../../../../features/workspace/RecordRow";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
import Link from "next/link";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { ScopeBadges } from "../../../../../../features/guardians/ScopeBadges";
import { familyData } from "../../../../../../features/guardians/server";
import {
  date,
  type Child,
  type Annual,
  type Page,
} from "../../../../../../features/guardians/types";
import "../../guardians/guardians.css";
export default async function ChildYears({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; student: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { center, student } = await params,
    q = await searchParams,
    root = `/workspace/${encodeURIComponent(center)}/family`,
    part = "/" + encodeURIComponent(student),
    child = await familyData<Child>(center, part),
    data = child
      ? await familyData<Page<Annual>>(
          center,
          part + "/years?page=" + (q.page || "1"),
        )
      : null;
  if (!child || !data)
    return (
      <div className="planning-empty">
        <h2>اطلاعات این فرزند در دسترس نیست</h2>
        <p>ارتباط فعال و محدودهٔ دسترسی در هر بار مشاهده بررسی می‌شود.</p>
        <Link prefetch={false} href={root}>
          بازگشت به فرزندان من
        </Link>
      </div>
    );
  return (
    <section className="planning-page">
      <PageHeader
        title={child.name}
        description={center === "academy" ? "دورهٔ موردنظر را انتخاب کنید" : "سال تحصیلی موردنظر را انتخاب کنید"}
        back={{ href: root, label: "فرزندان من" }}
      />
      <div className="family-scope-note">
        <strong>محدودهٔ ارتباط شما</strong>
        <p>
          {date(child.startsOn)} تا {date(child.endsOn)}
        </p>
        <ScopeBadges scopes={child.scopes} />
      </div>
      {(child.scopes.attendance || child.scopes.learning) && (
        <Link className="family-open" href={root + part + "/reports"}>
          گزارش حضور، فعالیت‌ها و نتایج ←
        </Link>
      )}
      <RecordList layout="details" key={data.page} title={center === "academy" ? "دوره‌های فرزند" : "سال‌های تحصیلی فرزند"} total={data.total} page={data.page} pageSize={data.pageSize}
        columns={[center === "academy" ? "دوره" : "سال تحصیلی", "بازهٔ قابل مشاهده", "دسترسی", "عملیات"]}
        items={data.items.map((annual) => ({ id: annual.id, searchText: annual.yearTitle,
          content: <RecordRow title={annual.yearTitle} href={root + part + "/" + annual.id}
            details={[{ label: "از", value: date(annual.startsOn) }, { label: "تا", value: date(annual.endsOn) }]}
            actions={<RecordOpen href={root + part + "/" + annual.id} label={"مشاهدهٔ " + annual.yearTitle + "، " + child.name}>{center === "academy" ? "مشاهدهٔ دوره" : "مشاهدهٔ سال"}</RecordOpen>}
          />
        }))}
        emptyTitle="ثبت‌نامی در محدودهٔ این ارتباط پیدا نشد"
        emptyDescription={center === "academy" ? "ممکن است هنوز دوره‌ای ثبت نشده یا تاریخ آن بیرون از محدودهٔ ارتباط باشد." : "ممکن است هنوز پروندهٔ سالانه ثبت نشده یا تاریخ آن بیرون از محدودهٔ ارتباط باشد."}
        footer={<PageLinks
        page={data?.page || 1}
        total={data?.total || 0}
        size={20}
        label="صفحه‌بندی سال‌های فرزند"
        href={(page) => root + part + "?page=" + page}
      />}
      />
    </section>
  );
}
