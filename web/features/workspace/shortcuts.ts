import type { Entry } from "./Navigation";

const titles: Record<string, string> = {
  classroom: "درس‌ها", attendance: "حضور", "attendance/daily": "حضور روزانه",
  "calendar/agenda": "برنامه", tasks: "کارها", family: "فرزندان",
  exams: "آزمون‌ها", "exam-schedule": "برنامه امتحانات", reports: "گزارش‌ها", marking: "تصحیح", members: "اعضا", tuition: "شهریه",
};

const priorities: Record<string, string[]> = {
  teacher: ["classroom", "attendance", "calendar/agenda"],
  student: ["classroom", "exams", "calendar/agenda"],
  guardian: ["family", "calendar/agenda", "tuition"],
  deputy: ["attendance/daily", "attendance", "calendar/agenda"],
  admin: ["members", "reports", "calendar/agenda"],
};

export function workspaceShortcuts(items: Entry[], role: string, root: string) {
  return (priorities[role] ?? ["classroom", "calendar/agenda", "tasks", "exams"])
    .flatMap((path) => {
      const item = items.find((entry) => entry.href === root + "/" + path);
      return item ? [{ ...item, shortTitle: titles[path] }] : [];
    }).slice(0, 3);
}
