import { PrintTable } from "./PrintTable";
import {
  attendanceStatuses,
  learningStatuses,
  date,
  datetime,
  minute,
  type Attendance,
  type Learning,
  type Overview,
  type LearningOverview,
} from "./types";
export type PrintPayload =
  | { kind: "individual"; section: "attendance"; report: Attendance }
  | { kind: "individual"; section: "learning"; report: Learning }
  | { kind: "attendance-overview"; report: Overview }
  | { kind: "learning-overview"; report: LearningOverview };
function percent(v: number | null) {
  return v === null ? "—" : (v / 100).toLocaleString("fa") + "٪";
}
export function PrintScope({ data }: { data: PrintPayload }) {
  const { query: q, labels } = data.report;
  let status = "";
  if (data.kind === "individual") {
    status =
      (data.section === "attendance" ? attendanceStatuses : learningStatuses)[
        data.report.query.status
      ] || "";
  } else {
    const names: Record<string, string> =
      data.kind === "attendance-overview"
        ? {
            absent: "دارای غیبت",
            late: "دارای تأخیر",
            pending: "دارای دفتر نهایی‌نشده",
          }
        : {
            missing: "دارای تکلیف بدون تحویل",
            overdue: "دارای تکلیف مهلت‌گذشته",
            unreleased: "دارای نتیجه منتشرنشده",
            late: "دارای تحویل دیرهنگام",
            scored: "دارای نمره منتشرشده",
          };
    status = names[data.report.query.focus] || "";
  }
  const items: [string, string][] = [
    ["سال", q.yearId ? labels.year || "سال انتخاب‌شده" : "همهٔ سال‌ها"],
    ["کلاس", q.classId ? labels.class || "کلاس انتخاب‌شده" : "همهٔ کلاس‌ها"],
    ["درس", q.offeringId ? labels.offering || "درس انتخاب‌شده" : "همهٔ درس‌ها"],
    ["پیگیری / وضعیت", status || "همه"],
  ];
  if (q.module)
    items.push(["پودمان", labels.module || q.module.toLocaleString("fa")]);
  if (data.kind !== "individual" && data.report.query.q)
    items.push(["جست‌وجو", data.report.query.q]);
  return (
    <dl className="education-print-scope">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function PrintContent({
  data,
  instructions,
}: {
  data: PrintPayload;
  instructions: boolean;
}) {
  if (data.kind === "individual" && data.section === "attendance") {
    const r = data.report,
      s = r.summary;
    return (
      <>
        <p className="education-print-note">
          آمار کل بازه و درس، پیش از فیلتر وضعیت: حاضر{" "}
          {s.present.toLocaleString("fa")} · غایب{" "}
          {s.absent.toLocaleString("fa")} · تأخیر {s.late.toLocaleString("fa")}{" "}
          · موجه {s.excused.toLocaleString("fa")} · حضور قطعی{" "}
          {percent(s.presencePercent)}. دفتر نهایی‌نشده{" "}
          {s.pending.toLocaleString("fa")} و جلسهٔ آینده{" "}
          {s.upcoming.toLocaleString("fa")} غیبت محسوب نمی‌شوند. مخرج درصد حضور
          شامل غیبت موجه است.
        </p>
        <PrintTable
          caption="جلسات مطابق فیلتر"
          headings={[
            "تاریخ",
            "درس / کلاس",
            "ساعت محلی",
            "وضعیت",
            "زمان آموزش",
            "تأخیر",
          ]}
          rows={r.rows.items.map((v) => ({
            id: v.id,
            cells: [
              date(v.date),
              <span key="course">
                {v.courseTitle}
                <br />
                {v.classTitle}
              </span>,
              <span key="time">
                <bdi>
                  {minute(v.startMinute)} – {minute(v.endMinute)}
                </bdi>
                <small>{v.timezone}</small>
              </span>,
              attendanceStatuses[v.status],
              v.teachingMinutes.toLocaleString("fa") + " دقیقه",
              v.lateMinutes.toLocaleString("fa") + " دقیقه",
            ],
          }))}
        />
      </>
    );
  }
  if (data.kind === "individual" && data.section === "learning") {
    const r = data.report,
      s = r.summary;
    return (
      <>
        <p className="education-print-note">
          کل بازه و درس، پیش از فیلتر وضعیت: {s.total.toLocaleString("fa")}{" "}
          فعالیت · بدون تحویل {s.missing.toLocaleString("fa")} · مهلت گذشته{" "}
          {s.overdue.toLocaleString("fa")} · نمرهٔ منتشرشده{" "}
          {s.scored.toLocaleString("fa")}. بازه بر اساس روز آغاز فعالیت است. این
          گزارش کارنامهٔ رسمی نیست.
        </p>
        <div className="education-print-activities">
          {r.rows.items.map((v) => (
            <article key={v.id}>
              <h2>{v.title}</h2>
              <p>
                {v.courseTitle} · {v.classTitle}
                {v.moduleTitle ? " · " + v.moduleTitle : ""}
              </p>
              <dl className="education-print-scope">
                <div>
                  <dt>وضعیت</dt>
                  <dd>{learningStatuses[v.status]}</dd>
                </div>
                <div>
                  <dt>مهلت</dt>
                  <dd>{datetime(v.dueAt, v.timezone)}</dd>
                </div>
                <div>
                  <dt>تحویل</dt>
                  <dd>
                    {datetime(v.submittedAt, v.timezone)}
                    {v.submissionVersion > 0 && (
                      <small>
                        نسخهٔ {v.submissionVersion.toLocaleString("fa")} ·{" "}
                        {v.late ? "با تأخیر" : "در موعد"}
                      </small>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>نتیجهٔ منتشرشده</dt>
                  <dd>
                    {v.score !== null
                      ? `${(v.score / 100).toLocaleString("fa")} از ${(v.maxScore / 100).toLocaleString("fa")}`
                      : v.reviewStatus === "exempt"
                        ? "معاف"
                        : "هنوز منتشر نشده"}
                  </dd>
                </div>
              </dl>
              {v.releasedAt && (
                <p>زمان انتشار نتیجه: {datetime(v.releasedAt, v.timezone)}</p>
              )}
              {v.feedback && (
                <div className="education-print-prose">
                  <strong>بازخورد منتشرشده</strong>
                  <p>{v.feedback}</p>
                </div>
              )}
              {instructions && (
                <div className="education-print-prose">
                  <strong>راهنمای فعالیت</strong>
                  <p>{v.body}</p>
                </div>
              )}
            </article>
          ))}
        </div>
      </>
    );
  }
  if (data.kind === "attendance-overview") {
    const r = data.report;
    return (
      <>
        <p className="education-print-note">
          جمعیت پیش از فیلتر پیگیری: {r.students.toLocaleString("fa")} هنرجو و{" "}
          {r.sessions.toLocaleString("fa")} جلسهٔ دارای مخاطب. شمار وضعیت‌ها
          به‌ازای هر هنرجو در هر جلسه است. درصد حضور، غیبت موجه را در مخرج شامل
          می‌شود؛ بدون وضعیت قطعی، درصد نامشخص است.
        </p>
        <PrintTable
          caption="پیگیری حضور هنرجویان"
          headings={[
            "هنرجو",
            "حاضر",
            "غایب",
            "تأخیر",
            "موجه",
            "دفتر باز",
            "آینده / لغو / برگزارنشده",
            "حضور قطعی",
          ]}
          rows={r.rows.items.map((v) => ({
            id: v.student,
            cells: [
              <span key="name">
                {v.name}
                <small>
                  <bdi>{v.student}</bdi>
                </small>
              </span>,
              v.summary.present.toLocaleString("fa"),
              v.summary.absent.toLocaleString("fa"),
              <span key="late">
                {v.summary.late.toLocaleString("fa")} جلسه
                <small>
                  {v.summary.lateMinutes.toLocaleString("fa")} دقیقه
                </small>
              </span>,
              v.summary.excused.toLocaleString("fa"),
              v.summary.pending.toLocaleString("fa"),
              `${v.summary.upcoming.toLocaleString("fa")} / ${v.summary.cancelled.toLocaleString("fa")} / ${v.summary.notHeld.toLocaleString("fa")}`,
              percent(v.summary.presencePercent),
            ],
          }))}
        />
      </>
    );
  }
  if (data.kind === "learning-overview") {
    const r = data.report;
    return (
      <>
        <p className="education-print-note">
          جمعیت پیش از فیلتر پیگیری: {r.students.toLocaleString("fa")} هنرجو و{" "}
          {r.activities.toLocaleString("fa")} فعالیت متمایز. شمارنده‌ها به‌ازای
          هر هنرجو در هر فعالیت‌اند و هم‌پوشانی دارند. «نتیجه منتشرنشده»
          می‌تواند تکلیف هنوز تحویل‌نشده را هم شامل شود. بازه بر اساس روز آغاز
          فعالیت است؛ این گزارش کارنامهٔ رسمی نیست.
        </p>
        <PrintTable
          caption="پیگیری تکالیف و نتایج هنرجویان"
          headings={[
            "هنرجو",
            "تکلیف فعال",
            "بدون تحویل",
            "مهلت گذشته",
            "تحویل‌شده",
            "دیرهنگام",
            "نمره منتشرشده",
            "معاف",
            "بدون نتیجه",
            "لغوشده",
          ]}
          rows={r.rows.items.map((v) => ({
            id: v.student,
            cells: [
              <span key="name">
                {v.name}
                <small>
                  <bdi>{v.student}</bdi>
                </small>
              </span>,
              ...[
                v.summary.assignments,
                v.summary.missing,
                v.summary.overdue,
                v.summary.submitted,
                v.summary.late,
                v.summary.scored,
                v.summary.exempt,
                v.summary.unreleased,
                v.summary.cancelled,
              ].map((n) => n.toLocaleString("fa")),
            ],
          }))}
        />
      </>
    );
  }
}
