import { QuickFilters } from "./QuickFilters";
import {
  date,
  datetime,
  minute,
  attendanceStatuses,
  learningStatuses,
  type Attendance,
  type Learning,
} from "./types";
export function Summary({ values }: { values: [string, string | number][] }) {
  return (
    <dl className="report-summary">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {typeof value === "number" ? value.toLocaleString("fa") : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function AttendanceResults({ data }: { data: Attendance }) {
  const s = data.summary;
  return (
    <>
      <Summary
        values={[
          ["جلسه در بازه", s.total],
          ["حاضر", s.present],
          ["غایب", s.absent],
          ["تأخیر", s.late],
          ["غیبت موجه", s.excused],
          [
            "درصد حضور قطعی",
            s.presencePercent === null
              ? "—"
              : (s.presencePercent / 100).toLocaleString("fa") + "٪",
          ],
          ["دفتر نهایی نشده", s.pending],
          ["جلسهٔ آینده", s.upcoming],
          ["لغوشده", s.cancelled],
          ["برگزار نشده", s.notHeld],
        ]}
      />
      <p className="report-note">
        درصد حضور: حاضر و تأخیر از کل وضعیت‌های قطعی، شامل غیبت موجه. دفتر باز،
        جلسهٔ آینده و جلسهٔ برگزارنشده غیبت محسوب نمی‌شوند. مجموع تأخیر:{" "}
        {s.lateMinutes.toLocaleString("fa")} دقیقه.
      </p>
      <div className="report-records">
        {data.rows.items.map((r) => (
          <article className="report-record" key={r.id} id={"report-record-" + r.id} tabIndex={-1}>
            <div className="report-record-heading">
              <div>
                <h3>{r.courseTitle}</h3>
                <p>{r.classTitle}</p>
              </div>
              <span className="report-badge" data-state={r.status}>
                {attendanceStatuses[r.status]}
              </span>
            </div>
            <dl className="report-details">
              <div>
                <dt>تاریخ جلسه</dt>
                <dd>{date(r.date)}</dd>
              </div>
              <div>
                <dt>ساعت محلی جلسه</dt>
                <dd>
                  <bdi>
                    {minute(r.startMinute)} – {minute(r.endMinute)}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt>زمان آموزش</dt>
                <dd>{r.teachingMinutes.toLocaleString("fa")} دقیقه</dd>
              </div>
              {r.status === "late" && (
                <div>
                  <dt>تأخیر</dt>
                  <dd>{r.lateMinutes.toLocaleString("fa")} دقیقه</dd>
                </div>
              )}
            </dl>
            {r.changeKind && (
              <small>
                {r.changeKind === "makeup" ? "جلسهٔ جبرانی" : "جلسهٔ جابه‌جاشده"}
              </small>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
export function LearningResults({
  data,
  onStatus,
}: {
  data: Learning;
  onStatus: (status: string) => void;
}) {
  const s = data.summary;
  return (
    <>
      <QuickFilters
        label="پیگیری سریع فعالیت‌ها"
        value={data.query.status}
        onChange={onStatus}
        items={[
          { value: "", label: "همهٔ فعالیت‌ها", count: s.total },
          { value: "not_submitted", label: "بدون تحویل", count: s.missing },
          { value: "overdue", label: "مهلت گذشته", count: s.overdue },
          { value: "all_submitted", label: "تحویل‌شده", count: s.submitted },
          { value: "scored", label: "نمره منتشرشده", count: s.scored },
          {
            value: "awaiting_result",
            label: "بدون نتیجه منتشرشده",
            count: s.unreleased,
          },
        ]}
      />
      <Summary
        values={[
          ["فعالیت در بازه", s.total],
          ["تکلیف فعال", s.assignments],
          ["بدون تحویل", s.missing],
          ["مهلت گذشته", s.overdue],
          ["تحویل شده", s.submitted],
          ["تحویل با تأخیر", s.late],
          ["نمره منتشرشده", s.scored],
          ["معاف", s.exempt],
          ["بدون نتیجه منتشرشده", s.unreleased],
          ["لغوشده", s.cancelled],
        ]}
      />
      {["not_submitted", "missing", "overdue"].includes(data.query.status) && (
        <p className="report-note">
          ترتیب پیگیری: موعدهای قدیمی‌تر ابتدا نمایش داده می‌شوند.
        </p>
      )}
      <p className="report-note">
        فقط فعالیت‌های آغازشده و نتایج منتشرشده نمایش داده می‌شوند. آمار تحویل،
        تأخیر و نتیجه می‌تواند هم‌پوشانی داشته باشد. بازهٔ تاریخ بر اساس روز آغاز
        فعالیت است.
      </p>
      <div className="report-records">
        {data.rows.items.map((r) => (
          <article className="report-record" key={r.id} id={"report-record-" + r.id} tabIndex={-1}>
            <div className="report-record-heading">
              <div>
                <small>
                  {r.kind === "assignment" ? "تکلیف" : "ارزشیابی"} ·{" "}
                  {r.courseTitle} · {r.classTitle}
                </small>
                <h3>{r.title}</h3>
                {r.moduleTitle && <p>{r.moduleTitle}</p>}
              </div>
              <span className="report-badge" data-state={r.status}>
                {learningStatuses[r.status]}
              </span>
            </div>
            <dl className="report-details">
              <div>
                <dt>مهلت</dt>
                <dd>{datetime(r.dueAt, r.timezone)}</dd>
              </div>
              <div>
                <dt>آخرین تحویل</dt>
                <dd>
                  {datetime(r.submittedAt, r.timezone)}
                  {r.submissionVersion > 0 && (
                    <small className="report-submission-meta">
                      نسخهٔ {r.submissionVersion.toLocaleString("fa")} ·{" "}
                      {r.late ? "تحویل با تأخیر" : "تحویل در موعد"}
                    </small>
                  )}
                </dd>
              </div>
              <div>
                <dt>نتیجه منتشرشده</dt>
                <dd>
                  {r.score !== null
                    ? `${(r.score / 100).toLocaleString("fa")} از ${(r.maxScore / 100).toLocaleString("fa")}`
                    : r.reviewStatus === "exempt"
                      ? "معاف"
                      : "هنوز منتشر نشده"}
                </dd>
              </div>
            </dl>
            {r.releasedAt && (
              <p className="report-note">
                زمان انتشار نتیجه: {datetime(r.releasedAt, r.timezone)}
              </p>
            )}
            {r.feedback && (
              <div className="report-feedback">
                <strong>بازخورد منتشرشده</strong>
                <p>{r.feedback}</p>
              </div>
            )}
            <details>
              <summary>راهنمای فعالیت</summary>
              <p className="report-body">{r.body}</p>
            </details>
          </article>
        ))}
      </div>
    </>
  );
}
