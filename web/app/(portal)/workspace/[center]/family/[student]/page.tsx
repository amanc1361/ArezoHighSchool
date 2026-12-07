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
        description="سال تحصیلی موردنظر را انتخاب کنید"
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
      {data.items.length ? (
        <div className="family-grid">
          {data.items.map((annual) => (
            <article className="family-child" key={annual.id}>
              <span className="planning-eyebrow">سال تحصیلی</span>
              <h2>{annual.yearTitle}</h2>
              <p className="family-dates">
                بازهٔ قابل مشاهده: {date(annual.startsOn)} تا{" "}
                {date(annual.endsOn)}
              </p>
              <Link
                prefetch={false}
                className="family-open"
                href={root + part + "/" + annual.id}
              >
                مشاهدهٔ سال تحصیلی <span aria-hidden>←</span>
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <div className="planning-empty">
          <h3>ثبت‌نامی در محدودهٔ این ارتباط پیدا نشد</h3>
          <p>
            ممکن است هنوز پروندهٔ سالانه ثبت نشده یا تاریخ آن بیرون از محدودهٔ
            ارتباط باشد.
          </p>
        </div>
      )}
      <nav
        className="instructor-pagination"
        aria-label="صفحه‌بندی سال‌های فرزند"
      >
        <span>
          {data.page > 1 && (
            <Link
              prefetch={false}
              href={root + part + "?page=" + (data.page - 1)}
            >
              قبلی
            </Link>
          )}
        </span>
        <span>{data.page.toLocaleString("fa")}</span>
        <span>
          {data.page * 20 < data.total && (
            <Link
              prefetch={false}
              href={root + part + "?page=" + (data.page + 1)}
            >
              بعدی
            </Link>
          )}
        </span>
      </nav>
    </section>
  );
}
