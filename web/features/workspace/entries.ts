import type { components } from "../identity/schema";
import type { Entry } from "./Navigation";
import { canSeeOnlineClass, isAcademy } from "./access";

export function workspaceEntries(center: string, w: components["schemas"]["Workspace"]): Entry[] {
  const base = "/workspace/" + encodeURIComponent(center);
  const items: Entry[] = [{ href: base, title: "پیشخوان" }];
  const managesMessages = w.smsAdmin || w.grants.includes("notifications.manage") || w.grants.includes("notifications.approve");
  if (w.grants.includes("members.view"))
    items.push({
      href: base + "/members",
      group: "کاربران و دسترسی‌ها",
      title: "کاربران و دسترسی",
    });
  if (w.grants.includes("groups.manage") && w.candidateGroups)
    items.push({
      href: base + "/groups",
      group: "سنجش و آزمون",
      title: "گروه‌های داوطلبان",
    });
  if (center === "academy" && w.grants.includes("education.manage") && w.grants.includes("enrollment.view") && w.grants.includes("finance.view"))
    items.push({ href: base + "/academy", group: "آموزش و برنامه‌ریزی", title: "دوره‌ها و ثبت‌نام ماهور" });
  if (
    center !== "academy" && (
    w.grants.includes("education.view") ||
    w.grants.includes("education.manage"))
  )
    items.push({
      href: base + "/education",
      group: "آموزش و برنامه‌ریزی",
      title: "ساختار آموزشی",
    });
  if (
    center !== "academy" && w.role !== "student" && w.role !== "guardian" && (
    w.grants.includes("education.view") ||
    w.grants.includes("education.manage"))
  )
    items.push({
      href: base + "/instructors",
      group: "آموزش و برنامه‌ریزی",
      title: "دبیران و ظرفیت تدریس",
    });
  if (
    center !== "academy" && w.role !== "student" && w.role !== "guardian" && (
    w.grants.includes("education.view") ||
    w.grants.includes("education.manage"))
  ) {
    items.push({
      href: base + "/resources",
      group: "آموزش و برنامه‌ریزی",
      title: "فضا و تجهیزات",
    });
    items.push({
      href: base + "/teaching",
      group: "آموزش و برنامه‌ریزی",
      title: "کلاس‌ها و ارائهٔ درس",
    });
  }
  if (
    center !== "academy" &&
    w.grants.some((g) => g === "enrollment.view" || g === "enrollment.manage")
  )
    items.push({
      href: base + "/enrollment",
      group: "هنرجویان و خانواده",
      title: "ثبت‌نام و انتخاب واحد",
    });
  if (w.grants.some((g) => g === "guardians.view" || g === "guardians.manage"))
    items.push({
      href: base + "/guardians",
      group: "هنرجویان و خانواده",
      title: isAcademy(center) ? "اولیا و خانوادهٔ کارآموزان" : "اولیا و دسترسی خانواده",
    });
  if (w.hasFamilyLinks || w.role === "guardian")
    items.push({
      href: base + "/family",
      group: "هنرجویان و خانواده",
      title: "فرزندان من",
    });
  items.push({
    href: base + "/sms",
    title: managesMessages ? "مدیریت پیام" : "پیام‌های من",
    group: managesMessages
      ? "مدیریت سامانه"
      : w.role === "student" || w.role === "guardian"
        ? "هنرجویان و خانواده"
        : "آموزش و برنامه‌ریزی",
  });
  const finance = w.grants.includes("finance.view");
  if (finance || w.grants.includes("tuition.mine"))
    items.push({
      href: base + "/tuition",
      title: finance ? "شهریه و اقساط" : "شهریهٔ من",
      group: finance ? "مدیریت سامانه" : "هنرجویان و خانواده",
    });
  if (w.grants.includes("system.backup"))
    items.push({
      href: base + "/backup",
      title: "پشتیبان‌گیری",
      group: "مدیریت سامانه",
    });
  if (canSeeOnlineClass(w))
    items.push({
      href: base + "/online-class",
      title: "کلاس آنلاین",
      group: w.onlineClass ? "آموزش و برنامه‌ریزی" : "مدیریت سامانه",
    });
  if (w.grants.includes("files.view"))
    items.push({
      href: base + "/files",
      title: "فایل‌های آموزشی",
      group: "آموزش و برنامه‌ریزی",
    });
  if (w.grants.includes("tasks.manage") || w.grants.includes("tasks.mine"))
    items.push({
      href: base + "/tasks",
      title: w.grants.includes("tasks.manage") ? "مدیریت کارها" : "کارهای من",
      group: "آموزش و برنامه‌ریزی",
    });
  if (["school","academy"].includes(center) && w.grants.includes("site.edit"))
    items.push({
      href: base + "/site",
      group: "مدیریت سامانه",
      title: "محتوای سایت",
    });
  if (["school","academy"].includes(center)&&w.grants.includes("site.messages"))
    items.push({href:base+"/site/messages",group:"مدیریت سامانه",title:"پیام‌های سایت"});
  if (
    w.grants.includes("questions.design") ||
    w.grants.includes("questions.view")
  )
    items.push({
      href: base + "/questions",
      group: "سنجش و آزمون",
      title: "بانک سؤال",
    });
  if (
    w.grants.includes("exams.design") ||
    w.grants.includes("exams.publish") ||
    w.role === "student"
  )
    items.push({
      href: base + "/exams",
      group: "سنجش و آزمون",
      title: w.role === "student" ? "آزمون‌های من" : "آزمون‌ها",
    });
  if (
    w.grants.includes("exams.schedule.view") ||
    w.grants.includes("exams.schedule.manage")
  )
    items.push({
      href: base + "/exam-schedule",
      group: "سنجش و آزمون",
      title: "برنامهٔ امتحانات",
    });
  if (
    w.grants.includes("answers.grade") ||
    w.grants.includes("results.publish")
  )
    items.push({
      href: base + "/marking",
      group: "سنجش و آزمون",
      title: "تصحیح و کارنامه",
    });
  if (w.grants.includes("answers.review"))
    items.push({
      href: base + "/reviewing",
      group: "سنجش و آزمون",
      title: "بازبینی و اعتراض",
    });
  if (
    w.grants.some(
      (g) =>
        g === "calendar.constraints.view" ||
        g === "calendar.constraints.manage",
    )
  )
    items.push({
      href: base + "/calendar",
      title: "تعطیلات و مسدودی منابع",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    center !== "academy" &&
    w.grants.some(
      (g) => g === "calendar.drafts.view" || g === "calendar.drafts.manage",
    )
  )
    items.push({
      href: base + "/calendar/sessions",
      title: "جلسات و برنامه‌ریزی",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    center !== "academy" &&
    w.grants.some(
      (g) => g === "calendar.bells.view" || g === "calendar.bells.manage",
    )
  )
    items.push({
      href: base + "/calendar/bells",
      title: "روزها و زنگ‌های مدرسه",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    center !== "academy" &&
    w.grants.some(
      (g) => g === "calendar.weekly.view" || g === "calendar.weekly.manage",
    )
  )
    items.push({
      href: base + "/calendar/weekly",
      title: "جدول هفتگی مدرسه",
      group: "آموزش و برنامه‌ریزی",
    });
  if (w.grants.includes("calendar.publications.mine"))
    items.push({
      href: base + "/calendar/agenda",
      title: "برنامهٔ من",
      group: "آموزش و برنامه‌ریزی",
    });
  if (w.role === "teacher")
    items.push({ href: base + "/availability", title: "زمان‌های آزاد من", group: "آموزش و برنامه‌ریزی" });
  if (!isAcademy(center) && w.grants.includes("attendance.daily"))
    items.push({ href: base + "/attendance/daily", title: "حضور روزانهٔ مدرسه", group: "آموزش و برنامه‌ریزی" });
  if (w.grants.some((g) => ["attendance.view", "attendance.manage", "attendance.reopen", "attendance.record"].includes(g)))
    items.push({
      href: base + "/attendance",
      title: "حضور و غیاب",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    w.grants.some((g) =>
      [
        "classroom.manage",
        "classroom.mine",
        "assignments.manage",
        "grades.edit",
        "grades.publish",
      ].includes(g),
    )
  )
    items.push({
      href: base + "/classroom",
      title: isAcademy(center) ? "دوره‌های من" : "میزکار درس‌ها",
      group: "آموزش و برنامه‌ریزی",
    });
  if (
    w.grants.some((g) =>
      ["reports.view", "reports.assigned", "reports.mine"].includes(g),
    )
  )
    items.push({
      href: base + "/reports",
      title: w.grants.some((g) =>
        ["reports.view", "reports.assigned"].includes(g),
      )
        ? isAcademy(center)
          ? "گزارش کارآموزان"
          : "گزارش هنرجویان"
        : "گزارش آموزشی من",
      group: "هنرجویان و خانواده",
    });
  if (w.grants.some((g) => g.endsWith(".delete")))
    items.push({
      href: base + "/deletions",
      group: "مدیریت سامانه",
      title: "حذف و بازیابی اطلاعات",
    });
  if (w.grants.includes("results.regrade") && w.grants.includes("questions.keys"))
    items.push({ href: base + "/regrading", group: "سنجش و آزمون", title: "اصلاح کلید و بازتصحیح" });
  if (w.grants.includes("questions.analyze"))
    items.push({ href: base + "/analysis", group: "سنجش و آزمون", title: "تحلیل آزمون" });
  return items;
}
