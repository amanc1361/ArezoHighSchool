import Link from "next/link";
import { Summary } from "./Results";
import { QuickFilters } from "./QuickFilters";
import { Pagination } from "../attendance/Pagination";
import { overviewParams } from "./overview-filters";
import type { LearningOverview } from "./types";
export function LearningOverviewResults({
  center,
  data,
  onFocus,
  onPage,
}: {
  center: string;
  data: LearningOverview;
  onFocus: (focus: string) => void;
  onPage: (page: number) => void;
}) {
  const s = data.summary;
  return (
    <>
      <Summary
        values={[
          ["هنرجو در بازه", data.students],
          ["فعالیت متمایز", data.activities],
          ["تکلیف تخصیص‌یافته — نفر‌فعالیت", s.assignments],
          ["بدون تحویل — نفر‌فعالیت", s.missing],
          ["مهلت گذشته — نفر‌فعالیت", s.overdue],
          ["نتیجهٔ نمره‌دار منتشرشده", s.scored],
        ]}
      />
      <p className="report-note">
        آمار فعالیت‌های آغازشده بر اساس روز آغاز فعالیت است. یک فعالیت با چند
        هنرجو، چند مورد پیگیری دارد. آمار کلی پیش از فیلتر پیگیری محاسبه می‌شود.
      </p>
      <QuickFilters
        label="پیگیری فعالیت‌های هنرجویان"
        value={data.query.focus}
        onChange={onFocus}
        items={[
          { value: "", label: "همهٔ هنرجویان", count: data.students },
          {
            value: "missing",
            label: "دارای تکلیف بدون تحویل",
            count: data.missingStudents,
          },
          {
            value: "overdue",
            label: "دارای تکلیف مهلت‌گذشته",
            count: data.overdueStudents,
          },
          {
            value: "unreleased",
            label: "دارای نتیجهٔ منتشرنشده",
            count: data.unreleasedStudents,
          },
          {
            value: "late",
            label: "دارای تحویل با تأخیر",
            count: data.lateStudents,
          },
          {
            value: "scored",
            label: "دارای نمرهٔ منتشرشده",
            count: data.scoredStudents,
          },
        ]}
      />
      <p className="report-note">
        شمارنده‌های پیگیری تعداد هنرجو هستند و هم‌پوشانی دارند. «نتیجه
        منتشرنشده» می‌تواند تکلیف هنوز تحویل‌نشده را هم شامل شود؛ معافیت
        منتشرشده نتیجه محسوب می‌شود.
      </p>
      <div className="overview-student-list">
        {data.rows.items.map((v) => {
          const p = overviewParams(data.query);
          p.delete("q");
          p.delete("focus");
          p.delete("order");
          p.delete("page");
          p.set("section", "learning");
          const status: Record<string, string> = {
            missing: "not_submitted",
            overdue: "overdue",
            unreleased: "awaiting_result",
            late: "all_late",
            scored: "scored",
          };
          p.set("status", status[data.query.focus] || "");
          p.set("returnSection", "learning");
          p.set("return", overviewParams(data.query).toString());
          const href =
            `/workspace/${encodeURIComponent(center)}/reports/students/${encodeURIComponent(v.student)}?` +
            p;
          return (
            <article className="report-record" key={v.student}>
              <div className="report-record-heading">
                <div>
                  <h3>{v.name}</h3>
                  <bdi>{v.student}</bdi>
                </div>
                <Link
                  prefetch={false}
                  className="overview-student-link"
                  href={href}
                >
                  مشاهدهٔ فعالیت‌ها و نتایج ←
                </Link>
              </div>
              <dl className="overview-student-stats">
                <div>
                  <dt>تکلیف فعال</dt>
                  <dd>{v.summary.assignments.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>بدون تحویل</dt>
                  <dd>{v.summary.missing.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>مهلت گذشته</dt>
                  <dd>{v.summary.overdue.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>تحویل‌شده</dt>
                  <dd>{v.summary.submitted.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>تحویل با تأخیر</dt>
                  <dd>{v.summary.late.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>بدون نتیجه منتشرشده</dt>
                  <dd>{v.summary.unreleased.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>نمره منتشرشده</dt>
                  <dd>{v.summary.scored.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>معافیت منتشرشده</dt>
                  <dd>{v.summary.exempt.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>لغوشده</dt>
                  <dd>{v.summary.cancelled.toLocaleString("fa")}</dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>
      {!data.rows.items.length && (
        <div className="report-empty">
          <h3>هنرجویی با این فیلترها پیدا نشد</h3>
          <p>
            بازه، درس و پودمان را بررسی کنید. نبود نتیجه به معنای نمرهٔ صفر نیست.
          </p>
        </div>
      )}
      <Pagination
        page={data.rows.page}
        size={data.rows.pageSize}
        total={data.rows.total}
        label="صفحه‌بندی نمای فعالیت‌ها"
        onChange={onPage}
      />
    </>
  );
}
