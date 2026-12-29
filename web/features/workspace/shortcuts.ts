import type { Entry } from "./Navigation";

const titles: Record<string, string> = {
  classroom: "درس‌ها", attendance: "حضور", "attendance/daily": "حضور روزانه",
  "calendar/agenda": "برنامه", tasks: "کارها", family: "فرزندان",
  exams: "آزمون‌ها", "exam-schedule": "برنامه امتحانات", reports: "گزارش‌ها", marking: "تصحیح", members: "اعضا", tuition: "شهریه",
  academy: "دوره‌ها", "online-class": "کلاس آنلاین",
};

const priorities: Record<string, string[]> = {
  teacher: ["classroom", "attendance", "calendar/agenda"],
  student: ["classroom", "exams", "reports"],
  guardian: ["family", "reports", "tuition"],
  deputy: ["attendance/daily", "attendance", "reports"],
  admin: ["members", "reports", "calendar/agenda"],
};

/** Mahour shortcuts point at academy sections, never school-only ones. */
const academyPriorities: Record<string, string[]> = {
  teacher: ["classroom", "calendar/agenda", "attendance"],
  student: ["classroom", "exams", "tuition"],
  guardian: ["family", "reports", "tuition"],
  deputy: ["academy", "tuition", "members"],
  admin: ["academy", "tuition", "members"],
};

export function workspaceShortcuts(items: Entry[], role: string, root: string, center?: string) {
  const table = center === "academy" ? academyPriorities : priorities;
  return (table[role] ?? ["classroom", "calendar/agenda", "tasks", "exams"])
    .flatMap((path) => {
      const item = items.find((entry) => entry.href === root + "/" + path);
      return item ? [{ ...item, shortTitle: titles[path] }] : [];
    }).slice(0, 3);
}
