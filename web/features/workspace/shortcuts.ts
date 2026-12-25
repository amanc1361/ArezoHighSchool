import type { Entry } from "./Navigation";

const titles: Record<string, string> = {
  classroom: "درس‌ها", attendance: "حضور", "attendance/daily": "حضور روزانه",
  "calendar/agenda": "برنامه", tasks: "کارها", family: "فرزندان",
  exams: "آزمون‌ها", reports: "گزارش‌ها", marking: "تصحیح", members: "کاربران",
};

const priorities: Record<string, string[]> = {
  teacher: ["classroom", "attendance", "marking", "exams", "calendar/agenda"],
  student: ["exams", "classroom", "calendar/agenda", "tasks"],
  guardian: ["family", "tasks"],
  deputy: ["attendance/daily", "attendance", "calendar/agenda", "tasks"],
  admin: ["reports", "attendance/daily", "members", "exams"],
};

export function workspaceShortcuts(items: Entry[], role: string, root: string) {
  return (priorities[role] ?? ["classroom", "calendar/agenda", "tasks", "exams"])
    .flatMap((path) => {
      const item = items.find((entry) => entry.href === root + "/" + path);
      return item ? [{ ...item, shortTitle: titles[path] }] : [];
    }).slice(0, 3);
}
