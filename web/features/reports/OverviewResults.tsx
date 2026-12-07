import Link from "next/link";
import { Summary } from "./Results";
import { QuickFilters } from "./QuickFilters";
import { Pagination } from "../attendance/Pagination";
import { overviewParams } from "./overview-filters";
import type { Overview } from "./types";
export function OverviewResults({
  center,
  data,
  onFocus,
  onPage,
}: {
  center: string;
  data: Overview;
  onFocus: (focus: string) => void;
  onPage: (page: number) => void;
}) {
  const s = data.summary;
  return (
    <>
      <Summary
        values={[
          ["هنرجو در بازه", data.students],
          ["جلسهٔ دارای مخاطب", data.sessions],
          ["حضور قطعی", s.present + s.late],
          ["غیبت قطعی", s.absent],
          ["دفتر نهایی‌نشده — نفرجلسه", s.pending],
          ["غیبت موجه", s.excused],
        ]}
      />
      <p className="report-note">
        وضعیت‌ها به‌ازای هر هنرجو در هر جلسه شمرده می‌شوند. حضور قطعی شامل حاضر
        و تأخیر است. آمار بالا پس از فیلتر سال، کلاس، درس، بازه و جست‌وجو، و پیش
        از فیلتر پیگیری محاسبه می‌شود.
      </p>
      <QuickFilters
        label="پیگیری حضور هنرجویان"
        value={data.query.focus}
        onChange={onFocus}
        items={[
          { value: "", label: "همهٔ هنرجویان", count: data.students },
          {
            value: "absent",
            label: "دارای غیبت قطعی",
            count: data.absentStudents,
          },
          { value: "late", label: "دارای تأخیر", count: data.lateStudents },
          {
            value: "pending",
            label: "دارای دفتر نهایی‌نشده",
            count: data.pendingStudents,
          },
        ]}
      />
      <p className="report-note">
        شمارنده‌های پیگیری تعداد هنرجو هستند و می‌توانند هم‌پوشانی داشته باشند.
      </p>
      <div className="overview-student-list">
        {data.rows.items.map((v) => {
          const p = overviewParams(data.query);
          p.delete("q");
          p.delete("focus");
          p.delete("order");
          p.delete("page");
          p.set("status", data.query.focus);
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
                  مشاهدهٔ گزارش فردی ←
                </Link>
              </div>
              <dl className="overview-student-stats">
                <div>
                  <dt>حاضر</dt>
                  <dd>{v.summary.present.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>غایب</dt>
                  <dd>{v.summary.absent.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>تأخیر</dt>
                  <dd>
                    {v.summary.late.toLocaleString("fa")} جلسه ·{" "}
                    {v.summary.lateMinutes.toLocaleString("fa")} دقیقه
                  </dd>
                </div>
                <div>
                  <dt>موجه</dt>
                  <dd>{v.summary.excused.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>دفتر نهایی‌نشده</dt>
                  <dd>{v.summary.pending.toLocaleString("fa")}</dd>
                </div>
                <div>
                  <dt>درصد حضور قطعی</dt>
                  <dd>
                    {v.summary.presencePercent === null
                      ? "—"
                      : (v.summary.presencePercent / 100).toLocaleString("fa") +
                        "٪"}
                  </dd>
                </div>
              </dl>
              <p className="report-note">
                {v.summary.total.toLocaleString("fa")} جلسه در بازه · آینده:{" "}
                {v.summary.upcoming.toLocaleString("fa")} · لغوشده:{" "}
                {v.summary.cancelled.toLocaleString("fa")} · برگزارنشده:{" "}
                {v.summary.notHeld.toLocaleString("fa")}
              </p>
            </article>
          );
        })}
      </div>
      {!data.rows.items.length && (
        <div className="report-empty">
          <h3>هنرجویی با این فیلترها پیدا نشد</h3>
          <p>
            نبود سابقه به معنای حضور کامل یا غیبت نیست. بازه، کلاس و فیلتر
            پیگیری را بررسی کنید.
          </p>
        </div>
      )}
      <Pagination
        page={data.rows.page}
        size={data.rows.pageSize}
        total={data.rows.total}
        label="صفحه‌بندی نمای حضور"
        onChange={onPage}
      />
    </>
  );
}
