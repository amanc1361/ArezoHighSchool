import {
  attendanceStatuses,
  learningStatuses,
  date,
  datetime,
  minute,
  type Export,
} from "./types";
export function csvCell(value: unknown) {
  let s = String(value ?? "");
  // Spreadsheets must treat user-supplied names and instructions as text.
  if (/^[\s\uFEFF]*[=+@\-\t\r\n]/u.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function reportCSV(data: Export): string {
  const a = data.attendance,
    l = data.learning;
  const rows: unknown[][] = a
    ? [
        [
          "هنرجو",
          "تاریخ",
          "شروع",
          "پایان",
          "منطقه زمانی",
          "درس",
          "کلاس",
          "وضعیت",
          "دقیقه تأخیر",
        ],
        ...a.rows.items.map((r) => [
          a.authority.name,
          date(r.date),
          minute(r.startMinute),
          minute(r.endMinute),
          r.timezone,
          r.courseTitle,
          r.classTitle,
          attendanceStatuses[r.status],
          r.lateMinutes,
        ]),
      ]
    : l
      ? [
          [
            "هنرجو",
            "فعالیت",
            "درس",
            "کلاس",
            "پودمان",
            "مهلت",
            "منطقه زمانی",
            "وضعیت",
            "زمان تحویل",
            "نمره",
            "از",
            "بازخورد منتشرشده",
          ],
          ...l.rows.items.map((r) => [
            l.authority.name,
            r.title,
            r.courseTitle,
            r.classTitle,
            r.moduleTitle,
            datetime(r.dueAt, r.timezone),
            r.timezone,
            learningStatuses[r.status],
            datetime(r.submittedAt, r.timezone),
            r.score === null ? "" : r.score / 100,
            r.maxScore / 100,
            r.feedback,
          ]),
        ]
      : [];
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function overviewCSV(data: import("./types").Overview): string {
  const header = [
    "هنرجو",
    "نام کاربری",
    "از تاریخ",
    "تا تاریخ",
    "کل نفرجلسه",
    "حاضر",
    "غایب",
    "تأخیر",
    "موجه",
    "دفتر نهایی‌نشده",
    "جلسهٔ آینده",
    "لغوشده",
    "برگزارنشده",
    "مجموع دقیقه تأخیر",
    "درصد حضور قطعی",
  ];
  const rows = data.rows.items.map((v) => [
    v.name,
    v.student,
    date(data.query.startsOn),
    date(data.query.endsOn),
    v.summary.total,
    v.summary.present,
    v.summary.absent,
    v.summary.late,
    v.summary.excused,
    v.summary.pending,
    v.summary.upcoming,
    v.summary.cancelled,
    v.summary.notHeld,
    v.summary.lateMinutes,
    v.summary.presencePercent === null ? "" : v.summary.presencePercent / 100,
  ]);
  return (
    "\uFEFF" +
    [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")
  );
}

export function learningOverviewCSV(
  data: import("./types").LearningOverview,
): string {
  const header = [
    "هنرجو",
    "نام کاربری",
    "از تاریخ آغاز فعالیت",
    "تا تاریخ آغاز فعالیت",
    "پودمان",
    "کل نفر‌فعالیت",
    "تکلیف فعال",
    "بدون تحویل",
    "مهلت گذشته",
    "تحویل‌شده",
    "تحویل با تأخیر",
    "نمره منتشرشده",
    "معافیت منتشرشده",
    "بدون نتیجه منتشرشده",
    "لغوشده",
  ];
  const rows = data.rows.items.map((v) => [
    v.name,
    v.student,
    date(data.query.startsOn),
    date(data.query.endsOn),
    data.query.module || "همه",
    v.summary.total,
    v.summary.assignments,
    v.summary.missing,
    v.summary.overdue,
    v.summary.submitted,
    v.summary.late,
    v.summary.scored,
    v.summary.exempt,
    v.summary.unreleased,
    v.summary.cancelled,
  ]);
  return (
    "\uFEFF" +
    [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")
  );
}
