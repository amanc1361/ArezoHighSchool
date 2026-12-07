import Link from "next/link";
import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { ScopeBadges } from "../../../../../features/guardians/ScopeBadges";
import { familyData } from "../../../../../features/guardians/server";
import {
  date,
  type Child,
  type Page,
} from "../../../../../features/guardians/types";
import "../guardians/guardians.css";
export default async function Family({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center),
    root = `/workspace/${encodeURIComponent(center)}/family`,
    data = await familyData<Page<Child>>(
      center,
      "?" + new URLSearchParams({ q: q.q || "", page: q.page || "1" }),
    );
  if (!w || !data)
    return (
      <div className="planning-empty">
        <h2>ورود به مرکز لازم است</h2>
        <Link prefetch={false} href="/login">
          ورود به سامانه
        </Link>
      </div>
    );
  const href = (page: number) =>
    root + "?" + new URLSearchParams({ q: q.q || "", page: String(page) });
  return (
    <section className="planning-page">
      <PageHeader
        title="فرزندان من"
        description="اطلاعات آموزشی مجاز هر فرزند، بر اساس ارتباط ثبت‌شدهٔ مرکز"
      />
      <div className="family-welcome">
        <div>
          <span className="planning-eyebrow">خانواده · {w.center.title}</span>
          <h2>سلام {w.name}</h2>
          <p>
            فرزند موردنظر را انتخاب کنید. فقط ارتباط‌هایی نمایش داده می‌شوند که
            اکنون فعال‌اند و در بازهٔ معتبر قرار دارند.
          </p>
        </div>
        <div className="guardian-count">
          <strong>{data.total.toLocaleString("fa")}</strong>
          <small>فرزند با ارتباط فعال</small>
        </div>
      </div>
      <form className="family-search" role="search">
        <label htmlFor="family-search">جست‌وجوی فرزند</label>
        <div>
          <input
            id="family-search"
            name="q"
            defaultValue={q.q || ""}
            maxLength={100}
            placeholder="نام یا نام کاربری فرزند"
          />
          <button>جست‌وجو</button>
        </div>
      </form>
      {data.items.length ? (
        <div className="family-grid">
          {data.items.map((child) => (
            <article className="family-child" key={child.student}>
              <div className="family-child-heading">
                <span className="family-avatar" aria-hidden>
                  {child.name.charAt(0)}
                </span>
                <div>
                  <h2>{child.name}</h2>
                  <small>نسبت شما: {child.kindTitle}</small>
                </div>
              </div>
              <div>
                <small>بخش‌های قابل مشاهده</small>
                <ScopeBadges scopes={child.scopes} />
              </div>
              <p className="family-dates">
                {date(child.startsOn)} تا {date(child.endsOn)}
              </p>
              <Link
                prefetch={false}
                className="family-open"
                href={root + "/" + encodeURIComponent(child.student)}
              >
                مشاهدهٔ اطلاعات آموزشی <span aria-hidden>←</span>
              </Link>
              {(child.scopes.attendance || child.scopes.learning) && (
                <Link
                  prefetch={false}
                  className="family-open"
                  href={
                    root + "/" + encodeURIComponent(child.student) + "/reports"
                  }
                >
                  گزارش حضور و نتایج <span aria-hidden>←</span>
                </Link>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="planning-empty">
          <span aria-hidden>◇</span>
          <h3>
            {q.q
              ? "فرزندی با این مشخصات پیدا نشد"
              : "ارتباط فعالی برای نمایش وجود ندارد"}
          </h3>
          <p>
            برای بررسی ثبت ارتباط، بازهٔ دسترسی یا فعال بودن حساب، با مسئول مرکز
            هماهنگ کنید.
          </p>
        </div>
      )}
      <nav className="instructor-pagination" aria-label="صفحه‌بندی فرزندان">
        <span>
          {data.page > 1 && (
            <Link prefetch={false} href={href(data.page - 1)}>
              قبلی
            </Link>
          )}
        </span>
        <span>صفحهٔ {data.page.toLocaleString("fa")}</span>
        <span>
          {data.page * 20 < data.total && (
            <Link prefetch={false} href={href(data.page + 1)}>
              بعدی
            </Link>
          )}
        </span>
      </nav>
    </section>
  );
}
