"use client";
import { useSoftReload } from "../workspace/SoftReload";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { useSearchParams } from "next/navigation";
import { PersianDateField } from "../../components/forms/PersianDateField";
import {
  addDays,
  gregorian,
  monthGrid,
  persian,
  persianMonths,
} from "../../lib/persian-date";
import { api, json, date } from "../notifications/types";
import styles from "./tasks.module.css";

/* Local types for the extended tasks API (backend contract is owned
   elsewhere; do not rely on the generated schema for the new fields). */
type Status = "todo" | "doing" | "review" | "done";
type Priority = "urgent" | "important" | "normal";
type Person = { id: string; name: string };
type ChecklistItem = { id?: string; title: string; done: boolean };
type Note = {
  author: string;
  createdAt: string;
  comment: string;
  filename: string;
  revision: number;
};
type Task = {
  id: string;
  title: string;
  description: string;
  revision: number;
  due: string;
  status: Status;
  owner: string;
  ownerName: string;
  helper: string;
  helperName: string;
  parent: string;
  prerequisite: string;
  blocked: boolean;
  children: number;
  completed: number;
  notes: Note[];
  priority: Priority;
  category: string;
  startDate: string;
  dueTime: string;
  approver: string;
  approverName: string;
  collaborators: Person[];
  checklist: ChecklistItem[];
  progress: number;
  returnReason: string;
};
type CalEvent = {
  id: string;
  date: string;
  title: string;
  kind: "session" | "exam";
  detail: string;
};
type Workspace = {
  manager: boolean;
  me: string;
  today: string;
  people: Person[];
  items: Task[];
  events: CalEvent[];
};

const states: Record<Status, string> = {
  todo: "در انتظار",
  doing: "در حال انجام",
  review: "منتظر تأیید",
  done: "انجام‌شده",
};
const statusOrder: Status[] = ["todo", "doing", "review", "done"];
const priorities: Record<Priority, string> = {
  urgent: "فوری",
  important: "مهم",
  normal: "عادی",
};
const count = (n: number) => n.toLocaleString("fa-IR");
const faDigits = (value: string) =>
  value.replace(/[0-9]/g, (d) => count(Number(d)));
const weekdayNames = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنجشنبه",
  "جمعه",
];
/** Saturday-first weekday index (0 = Saturday … 6 = Friday). */
const weekdayIndex = (value: string) =>
  (new Date(value.slice(0, 10) + "T12:00:00Z").getUTCDay() + 1) % 7;
function jalaliParts(value: string) {
  const [year, month, day] = persian(value).split("/").map(Number);
  return { year, month, day };
}
const dayText = (value: string) => {
  if (!value) return "";
  const { month, day } = jalaliParts(value);
  return count(day) + " " + persianMonths[month - 1];
};
const fullDayText = (value: string) => {
  if (!value) return "";
  const { year } = jalaliParts(value);
  return (
    weekdayNames[weekdayIndex(value)] +
    " " +
    dayText(value) +
    " " +
    year.toLocaleString("fa-IR", { useGrouping: false })
  );
};
const diffDays = (from: string, to: string) =>
  Math.round(
    (Date.parse(to.slice(0, 10) + "T12:00:00Z") -
      Date.parse(from.slice(0, 10) + "T12:00:00Z")) /
      86400000,
  );
const isLate = (t: Task, today: string) =>
  t.status !== "done" && t.due < today;
function dueLabel(t: Task, today: string) {
  const diff = diffDays(today, t.due);
  const time = t.dueTime ? " · " + faDigits(t.dueTime.slice(0, 5)) : "";
  if (t.status === "done") return "موعد " + dayText(t.due);
  if (diff < 0) return count(-diff) + " روز معوق";
  if (diff === 0) return "امروز" + time;
  if (diff === 1) return "فردا" + time;
  return weekdayNames[weekdayIndex(t.due)] + " " + dayText(t.due) + time;
}
function progressOf(t: Task) {
  if (t.checklist.length)
    return Math.round(
      (t.checklist.filter((c) => c.done).length / t.checklist.length) * 100,
    );
  if (typeof t.progress === "number" && t.progress > 0)
    return Math.min(100, Math.round(t.progress));
  if (t.children > 0) return Math.round((t.completed / t.children) * 100);
  return t.status === "done" ? 100 : 0;
}
const isMine = (t: Task, me: string) =>
  !!me &&
  (t.owner === me ||
    t.approver === me ||
    t.collaborators.some((c) => c.id === me));
const canWork = (t: Task, me: string, manager: boolean) =>
  manager ||
  (!!me &&
    (t.owner === me || t.collaborators.some((c) => c.id === me)));
const canApprove = (t: Task, me: string, manager: boolean) =>
  manager || (!!me && !!t.approver && t.approver === me);

type StageAction = {
  label: string;
  to: Status;
  kind: "primary" | "ghost" | "danger";
  needsReason?: boolean;
};
function stageActions(t: Task, me: string, manager: boolean): StageAction[] {
  if (t.status === "todo")
    return canWork(t, me, manager) && !t.blocked
      ? [{ label: "شروع کار", to: "doing", kind: "primary" }]
      : [];
  if (t.status === "doing")
    return canWork(t, me, manager)
      ? [
          t.priority === "normal"
            ? { label: "اتمام کار", to: "done", kind: "primary" }
            : {
                label: "ارسال برای بررسی",
                to: "review",
                kind: "primary",
              },
        ]
      : [];
  if (t.status === "review")
    return canApprove(t, me, manager)
      ? [
          { label: "تأیید و اتمام", to: "done", kind: "primary" },
          {
            label: "برگرداندن",
            to: "doing",
            kind: "danger",
            needsReason: true,
          },
        ]
      : [];
  return canWork(t, me, manager)
    ? [{ label: "بازگشایی", to: "todo", kind: "ghost" }]
    : [];
}

/** Validate a drag-and-drop / direct move; maps doing→done for
    important/urgent tasks to review instead of completing them. */
function moveGuard(
  t: Task,
  to: Status,
  me: string,
  manager: boolean,
): { to: Status; note?: string } | { error: string } | { needsReason: true } {
  if (to === t.status) return { error: "" };
  if (t.blocked && to !== "todo")
    return { error: "این کار منتظر پیش‌نیاز است و هنوز نمی‌تواند شروع شود." };
  if (t.status === "review" && to === "doing") {
    if (!canApprove(t, me, manager))
      return { error: "برگرداندن این کار با تأییدکننده است." };
    return { needsReason: true };
  }
  if (to === "done" && t.status === "review") {
    if (!canApprove(t, me, manager))
      return { error: "تأیید این کار با تأییدکننده است." };
    return { to };
  }
  if (!canWork(t, me, manager))
    return { error: "اجازهٔ جابه‌جایی این کار را ندارید." };
  if (to === "done" && t.priority !== "normal")
    return {
      to: "review",
      note: "کار مهم/فوری برای بررسی ارسال شد و پس از تأیید انجام‌شده می‌شود.",
    };
  return { to };
}

function normalize(data: Workspace): Workspace {
  return {
    manager: !!data.manager,
    me: data.me || "",
    today: data.today,
    people: data.people || [],
    events: data.events || [],
    items: (data.items || []).map((t) => ({
      ...t,
      description: t.description || "",
      helper: t.helper || "",
      helperName: t.helperName || "",
      parent: t.parent || "",
      prerequisite: t.prerequisite || "",
      notes: t.notes || [],
      priority: t.priority || "normal",
      category: t.category || "",
      startDate: t.startDate || "",
      dueTime: t.dueTime || "",
      approver: t.approver || "",
      approverName: t.approverName || "",
      collaborators:
        t.collaborators && t.collaborators.length
          ? t.collaborators
          : t.helper
            ? [{ id: t.helper, name: t.helperName }]
            : [],
      checklist: t.checklist || [],
      progress: typeof t.progress === "number" ? t.progress : 0,
      returnReason: t.returnReason || "",
    })),
  };
}

const avatarColors = ["#712272", "#1a92d1", "#b8860b", "#2e7d6b", "#90278e"];
function Avatar({ name, seed }: { name: string; seed: string }) {
  let hash = 0;
  for (const ch of seed || name) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  return (
    <span
      className={styles.avatar}
      style={{ background: avatarColors[hash % avatarColors.length] }}
      title={name}
      aria-hidden
    >
      {(name || "؟").trim().charAt(0)}
    </span>
  );
}
function Participants({ t }: { t: Task }) {
  const people = [
    { id: t.owner, name: t.ownerName },
    ...t.collaborators.filter((c) => c.id !== t.owner),
  ];
  return (
    <span className={styles.participants}>
      <span className={styles.avatars}>
        {people.slice(0, 4).map((p) => (
          <Avatar key={p.id} name={p.name} seed={p.id} />
        ))}
        {people.length > 4 && (
          <span className={styles.avatarMore}>+{count(people.length - 4)}</span>
        )}
      </span>
      <span className={styles.ownerName}>{t.ownerName}</span>
    </span>
  );
}
function Chips({ t }: { t: Task }) {
  return (
    <span className={styles.chips}>
      <span className={styles.chip} data-priority={t.priority}>
        {priorities[t.priority]}
      </span>
      {t.category && (
        <span className={styles.chip} data-kind="category">
          {t.category}
        </span>
      )}
      {t.blocked && (
        <span className={styles.chip} data-kind="blocked">
          منتظر پیش‌نیاز
        </span>
      )}
    </span>
  );
}
function Progress({ t }: { t: Task }) {
  const value = progressOf(t);
  if (!t.checklist.length && !value) return null;
  const doneCount = t.checklist.filter((c) => c.done).length;
  return (
    <span className={styles.progress}>
      <span className={styles.progressMeta}>
        <span>
          {t.checklist.length
            ? "چک‌لیست " +
              count(doneCount) +
              " از " +
              count(t.checklist.length)
            : "پیشرفت"}
        </span>
        <span>{count(value)}٪</span>
      </span>
      <span
        className={styles.progressTrack}
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={"پیشرفت " + t.title}
      >
        <span style={{ inlineSize: value + "%" }} />
      </span>
    </span>
  );
}

async function encodeFile(file: File) {
  if (file.size > 2 * 1024 * 1024)
    throw Error("حجم فایل باید حداکثر ۲ مگابایت باشد.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("خواندن فایل ممکن نشد."));
    reader.readAsDataURL(file);
  });
}
function AttachmentPicker() {
  const [name, setName] = useState("");
  return (
    <label className={styles.file}>
      <span>انتخاب فایل</span>
      <span>{name || "حداکثر ۲ مگابایت"}</span>
      <input
        type="file"
        name="file"
        aria-label="انتخاب فایل"
        onChange={(event) => setName(event.target.files?.[0]?.name || "")}
      />
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Calendar: Jalali month/week, sessions & exams overlay, day panel   */
/* ------------------------------------------------------------------ */
function TaskCalendar({
  items,
  events,
  today,
  me,
  manager,
  people,
  busy,
  open,
  onReschedule,
  onNewForDay,
}: {
  items: Task[];
  events: CalEvent[];
  today: string;
  me: string;
  manager: boolean;
  people: Person[];
  busy: boolean;
  open: (id: string) => void;
  onReschedule: (t: Task, due: string) => void;
  onNewForDay: (due: string) => void;
}) {
  const [mode, setMode] = useState<"month" | "week">("month");
  const modeTouched = useRef(false);
  const [anchor, setAnchor] = useState(today);
  const [selectedDay, setSelectedDay] = useState(today);
  const [scope, setScope] = useState(manager || !me ? "all" : "mine");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [dragOver, setDragOver] = useState("");
  useEffect(() => {
    // Mobile defaults to the weekly view until the user picks a mode.
    if (!modeTouched.current && window.matchMedia("(max-width: 750px)").matches)
      setMode("week");
  }, []);

  const scoped = items.filter((t) => {
    if (overdueOnly && !isLate(t, today)) return false;
    if (scope === "all") return true;
    if (scope === "mine") return isMine(t, me);
    return (
      t.owner === scope ||
      t.approver === scope ||
      t.collaborators.some((c) => c.id === scope)
    );
  });

  const { year, month, day: anchorDay } = jalaliParts(anchor);
  const days =
    mode === "month"
      ? monthGrid(year, month)
      : Array.from({ length: 7 }, (_, i) => {
          const date = addDays(anchor, i - weekdayIndex(anchor));
          const p = jalaliParts(date);
          return { date, ...p, inMonth: true };
        });
  const title =
    mode === "month"
      ? persianMonths[month - 1] +
        " " +
        year.toLocaleString("fa-IR", { useGrouping: false })
      : dayText(days[0].date) + " تا " + fullDayText(days[6].date);

  function shift(delta: number) {
    if (mode === "week") {
      setAnchor(addDays(anchor, delta * 7));
      return;
    }
    const index = year * 12 + month - 1 + delta;
    const y = Math.floor(index / 12),
      m = (index % 12) + 1;
    if (y < 1300 || y > 1600) return;
    const next = gregorian(`${y}/${m}/${Math.min(anchorDay, 28)}`);
    if (next) setAnchor(next);
  }
  function drop(event: DragEvent, due: string) {
    event.preventDefault();
    setDragOver("");
    const id = event.dataTransfer.getData("text/plain");
    const task = items.find((t) => t.id === id);
    if (task && task.due !== due) onReschedule(task, due);
  }

  const dayTasks = scoped
    .filter((t) => t.due === selectedDay)
    .sort((a, b) => a.dueTime.localeCompare(b.dueTime));
  const dayEvents = events.filter((e) => e.date === selectedDay);

  return (
    <section className={styles.calendar} aria-label="تقویم کارها">
      <div className={styles.calHead}>
        <div className={styles.calNav}>
          <button type="button" onClick={() => shift(-1)}>
            {mode === "month" ? "ماه قبل" : "هفتهٔ قبل"}
          </button>
          <strong aria-live="polite">{title}</strong>
          <button type="button" onClick={() => shift(1)}>
            {mode === "month" ? "ماه بعد" : "هفتهٔ بعد"}
          </button>
          <button
            type="button"
            className={styles.todayBtn}
            onClick={() => {
              setAnchor(today);
              setSelectedDay(today);
            }}
          >
            امروز
          </button>
        </div>
        <div className={styles.segmented} role="group" aria-label="نمای تقویم">
          {(
            [
              ["week", "هفتگی"],
              ["month", "ماهانه"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => {
                modeTouched.current = true;
                setMode(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.calFilters}>
        <select
          aria-label="محدودهٔ کارهای تقویم"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="mine">کارهای من</option>
          <option value="all">همهٔ کارها</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <label className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
          />
          فقط معوق‌ها
        </label>
        <span className={styles.legend} aria-label="راهنمای رنگ‌ها">
          <span data-legend="urgent">فوری</span>
          <span data-legend="important">مهم</span>
          <span data-legend="normal">عادی</span>
          <span data-legend="late">معوق</span>
          <span data-legend="session">جلسه</span>
          <span data-legend="exam">آزمون</span>
        </span>
      </div>
      <div className={styles.calGrid} data-mode={mode}>
        {weekdayNames.map((name, i) => (
          <strong key={name} data-friday={i === 6}>
            <span className={styles.weekdayFull}>{name}</span>
            <span className={styles.weekdayShort}>{name.charAt(0)}</span>
          </strong>
        ))}
        {days.map((day) => {
          const dayItems = scoped.filter((t) => t.due === day.date);
          const dayEvts = events.filter((e) => e.date === day.date);
          const friday = weekdayIndex(day.date) === 6;
          return (
            <div
              key={day.date}
              className={styles.calDay}
              data-today={day.date === today}
              data-selected={day.date === selectedDay}
              data-friday={friday}
              data-outside={!day.inMonth}
              data-weekday={weekdayNames[weekdayIndex(day.date)]}
              data-dragover={dragOver === day.date}
              onClick={() => setSelectedDay(day.date)}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(day.date);
              }}
              onDragLeave={() => setDragOver("")}
              onDrop={(e) => drop(e, day.date)}
            >
              <button
                type="button"
                className={styles.calDayNum}
                aria-label={fullDayText(day.date)}
                aria-pressed={day.date === selectedDay}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedDay(day.date);
                }}
              >
                {count(day.day)}
                {day.date === today && <small>امروز</small>}
              </button>
              <div className={styles.calChips}>
                {dayItems.slice(0, mode === "week" ? 6 : 3).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={styles.calChip}
                    data-priority={t.priority}
                    data-late={isLate(t, today)}
                    data-done={t.status === "done"}
                    draggable={!busy && (manager || t.owner === me)}
                    title={t.title + " · " + t.ownerName}
                    onDragStart={(e) =>
                      e.dataTransfer.setData("text/plain", t.id)
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      open(t.id);
                    }}
                  >
                    {isLate(t, today) && (
                      <span className={styles.lateMark} aria-label="معوق" />
                    )}
                    <span>{t.title}</span>
                  </button>
                ))}
                {dayItems.length > (mode === "week" ? 6 : 3) && (
                  <span className={styles.calMore}>
                    +{count(dayItems.length - (mode === "week" ? 6 : 3))} کار
                    دیگر
                  </span>
                )}
                {dayEvts.slice(0, 2).map((e) => (
                  <span
                    key={e.id}
                    className={styles.calEvent}
                    data-kind={e.kind}
                    title={e.detail || e.title}
                  >
                    {e.kind === "exam" ? "آزمون · " : "جلسه · "}
                    {e.title}
                  </span>
                ))}
                {dayEvts.length > 2 && (
                  <span className={styles.calMore}>
                    +{count(dayEvts.length - 2)} رویداد دیگر
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className={styles.dayPanel}>
        <div className={styles.dayPanelHead}>
          <h2>{fullDayText(selectedDay)}</h2>
          {manager && (
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => onNewForDay(selectedDay)}
            >
              + کار جدید برای این روز
            </button>
          )}
        </div>
        {dayEvents.map((e) => (
          <div key={e.id} className={styles.dayEvent} data-kind={e.kind}>
            <span className={styles.chip} data-kind={e.kind}>
              {e.kind === "exam" ? "آزمون" : "جلسه"}
            </span>
            <span>
              <strong>{e.title}</strong>
              {e.detail && <small>{e.detail}</small>}
            </span>
          </div>
        ))}
        {dayTasks.map((t) => (
          <button
            key={t.id}
            type="button"
            className={styles.dayTask}
            onClick={() => open(t.id)}
          >
            <span className={styles.chip} data-priority={t.priority}>
              {priorities[t.priority]}
            </span>
            <span className={styles.dayTaskTitle}>
              <strong>{t.title}</strong>
              <small>
                {t.ownerName} · {states[t.status]}
                {t.dueTime && " · ساعت " + faDigits(t.dueTime.slice(0, 5))}
                {isLate(t, today) && " · معوق"}
              </small>
            </span>
          </button>
        ))}
        {!dayTasks.length && !dayEvents.length && (
          <p className={styles.muted}>در این روز کار یا رویدادی نیست.</p>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Report: per-person workload                                        */
/* ------------------------------------------------------------------ */
function TaskReport({
  items,
  people,
  me,
  manager,
  today,
}: {
  items: Task[];
  people: Person[];
  me: string;
  manager: boolean;
  today: string;
}) {
  let persons = manager ? [...people] : people.filter((p) => p.id === me);
  if (manager)
    for (const t of items)
      if (t.owner && !persons.some((p) => p.id === t.owner))
        persons.push({ id: t.owner, name: t.ownerName });
  if (!persons.length && me) persons = [{ id: me, name: "من" }];
  const rows = persons
    .map((person) => {
      const own = items.filter((t) => t.owner === person.id);
      const active = own.filter((t) => t.status !== "done").length;
      const overdue = own.filter((t) => isLate(t, today)).length;
      const done = own.filter((t) => t.status === "done").length;
      const review = own.filter((t) => t.status === "review").length;
      const awaiting = items.filter(
        (t) => t.status === "review" && t.approver === person.id,
      ).length;
      const rate = own.length ? Math.round((done / own.length) * 100) : 0;
      return { person, total: own.length, active, overdue, done, review, awaiting, rate };
    })
    .sort((a, b) => b.overdue - a.overdue || b.active - a.active);
  return (
    <section className={styles.report} aria-label="گزارش بار کاری افراد">
      <h2>{manager ? "گزارش افراد" : "گزارش من"}</h2>
      {!rows.length ? (
        <p className={styles.muted}>فردی برای گزارش وجود ندارد.</p>
      ) : (
        <div className={styles.reportGrid}>
          {rows.map((row) => (
            <article key={row.person.id} className={styles.reportCard}>
              <header>
                <Avatar name={row.person.name} seed={row.person.id} />
                <strong>{row.person.name}</strong>
                {row.person.id === me && (
                  <span className={styles.chip} data-kind="category">
                    من
                  </span>
                )}
              </header>
              <div className={styles.reportStats}>
                <span>
                  <strong>{count(row.active)}</strong> فعال
                </span>
                <span data-late={row.overdue > 0}>
                  <strong>{count(row.overdue)}</strong> معوق
                </span>
                <span>
                  <strong>{count(row.review)}</strong> منتظر تأیید
                </span>
                <span>
                  <strong>{count(row.done)}</strong> انجام‌شده
                </span>
              </div>
              <span className={styles.progress}>
                <span className={styles.progressMeta}>
                  <span>نرخ اتمام</span>
                  <span>{count(row.rate)}٪</span>
                </span>
                <span
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-valuenow={row.rate}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={"نرخ اتمام " + row.person.name}
                >
                  <span style={{ inlineSize: row.rate + "%" }} />
                </span>
              </span>
              {row.awaiting > 0 && (
                <small className={styles.muted}>
                  {count(row.awaiting)} کار منتظر تأیید اوست.
                </small>
              )}
              {!row.total && (
                <small className={styles.muted}>هنوز کاری به او واگذار نشده است.</small>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Editor                                                             */
/* ------------------------------------------------------------------ */
type SaveValues = {
  title: string;
  description: string;
  owner: string;
  collaborators: string[];
  approver: string;
  priority: Priority;
  category: string;
  startDate: string;
  due: string;
  dueTime: string;
  parent: string;
  prerequisite: string;
  checklist: { title: string; done: boolean }[];
};
function TaskEditor({
  task,
  people,
  items,
  categories,
  presetDue,
  busy,
  onSave,
  onCancel,
  onDirty,
}: {
  task: Task | null;
  people: Person[];
  items: Task[];
  categories: string[];
  presetDue: string;
  busy: boolean;
  onSave: (values: SaveValues) => void;
  onCancel?: () => void;
  onDirty: () => void;
}) {
  const [title, setTitle] = useState(task?.title || "");
  const [owner, setOwner] = useState(task?.owner || "");
  const [collaborators, setCollaborators] = useState<string[]>(
    task?.collaborators.map((c) => c.id) || [],
  );
  const [approver, setApprover] = useState(task?.approver || "");
  const [priority, setPriority] = useState<Priority>(task?.priority || "normal");
  const [category, setCategory] = useState(task?.category || "");
  const [startDate, setStartDate] = useState(task?.startDate || "");
  const [due, setDue] = useState(task?.due || presetDue);
  const [dueTime, setDueTime] = useState(task?.dueTime?.slice(0, 5) || "");
  const [description, setDescription] = useState(task?.description || "");
  const [checklist, setChecklist] = useState<{ title: string; done: boolean }[]>(
    task?.checklist.map((c) => ({ title: c.title, done: c.done })) || [],
  );
  const [parent, setParent] = useState(task?.parent || "");
  const [prerequisite, setPrerequisite] = useState(task?.prerequisite || "");
  const [localError, setLocalError] = useState("");
  const touched = () => onDirty();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setLocalError("عنوان کار را وارد کنید.");
    if (!owner) return setLocalError("مسئول کار را انتخاب کنید.");
    if (!due) return setLocalError("موعد کار را به تاریخ شمسی وارد کنید.");
    if (startDate && startDate > due)
      return setLocalError("تاریخ شروع نمی‌تواند بعد از موعد انجام باشد.");
    setLocalError("");
    onSave({
      title: title.trim(),
      description: description.trim(),
      owner,
      collaborators: collaborators.filter((id) => id !== owner),
      approver,
      priority,
      category: category.trim(),
      startDate,
      due,
      dueTime,
      parent,
      prerequisite,
      checklist: checklist
        .map((c) => ({ title: c.title.trim(), done: c.done }))
        .filter((c) => c.title),
    });
  }
  const relatedOptions = items.filter((t) => t.id !== task?.id);
  return (
    <form
      className={styles.panel}
      onSubmit={submit}
      onChange={touched}
      aria-label={task ? "ویرایش کار" : "کار جدید"}
    >
      <fieldset disabled={busy} className={styles.fieldset}>
        {localError && (
          <p role="alert" className={styles.warning}>
            {localError}
          </p>
        )}
        <label>
          عنوان کار
          <input
            required
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثلاً آماده‌سازی برنامهٔ امتحانات نوبت اول"
          />
        </label>
        <div className={styles.pair}>
          <label>
            مسئول
            <select
              required
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
            >
              <option value="">انتخاب مسئول</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            تأییدکننده
            <select
              value={approver}
              onChange={(e) => setApprover(e.target.value)}
            >
              <option value="">بدون تأییدکننده (مدیر)</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={styles.fieldBlock}>
          <span className={styles.fieldLabel}>اولویت</span>
          <div className={styles.segmented} role="group" aria-label="اولویت کار">
            {(Object.keys(priorities) as Priority[]).map((key) => (
              <button
                key={key}
                type="button"
                data-priority={key}
                aria-pressed={priority === key}
                onClick={() => {
                  setPriority(key);
                  touched();
                }}
              >
                {priorities[key]}
              </button>
            ))}
          </div>
          {priority !== "normal" && (
            <small className={styles.muted}>
              کار مهم/فوری پس از انجام برای بررسی تأییدکننده ارسال می‌شود.
            </small>
          )}
        </div>
        <div className={styles.fieldBlock}>
          <span className={styles.fieldLabel}>همکاران</span>
          {people.length ? (
            <div className={styles.peopleChecks}>
              {people.map((p) => (
                <label key={p.id} className={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={collaborators.includes(p.id)}
                    disabled={p.id === owner}
                    onChange={(e) =>
                      setCollaborators((current) =>
                        e.target.checked
                          ? [...current, p.id]
                          : current.filter((id) => id !== p.id),
                      )
                    }
                  />
                  <Avatar name={p.name} seed={p.id} />
                  {p.name}
                </label>
              ))}
            </div>
          ) : (
            <small className={styles.muted}>فردی برای انتخاب نیست.</small>
          )}
        </div>
        <div className={styles.pair}>
          <label>
            دسته / برچسب
            <input
              value={category}
              maxLength={60}
              list="task-categories"
              onChange={(e) => setCategory(e.target.value)}
              placeholder="مثلاً امتحانات، مالی، ثبت‌نام"
            />
            <datalist id="task-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            ساعت سررسید
            <input
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
            />
          </label>
        </div>
        <div className={styles.pair}>
          <PersianDateField
            label="تاریخ شروع"
            required={false}
            value={startDate}
            onChange={(value) => {
              setStartDate(value);
              touched();
            }}
          />
          <PersianDateField
            label="موعد انجام"
            value={due}
            onChange={(value) => {
              setDue(value);
              touched();
            }}
          />
        </div>
        <label>
          توضیحات
          <textarea
            rows={3}
            maxLength={4000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className={styles.fieldBlock}>
          <span className={styles.fieldLabel}>چک‌لیست</span>
          {checklist.map((item, index) => (
            <div key={index} className={styles.checkRow}>
              <input
                type="checkbox"
                aria-label={"انجام‌شده: " + (item.title || "مورد چک‌لیست")}
                checked={item.done}
                onChange={(e) =>
                  setChecklist((current) =>
                    current.map((c, i) =>
                      i === index ? { ...c, done: e.target.checked } : c,
                    ),
                  )
                }
              />
              <input
                value={item.title}
                maxLength={160}
                placeholder="عنوان مورد چک‌لیست"
                aria-label="عنوان مورد چک‌لیست"
                onChange={(e) =>
                  setChecklist((current) =>
                    current.map((c, i) =>
                      i === index ? { ...c, title: e.target.value } : c,
                    ),
                  )
                }
              />
              <button
                type="button"
                className={styles.ghostBtn}
                aria-label="حذف مورد چک‌لیست"
                onClick={() => {
                  setChecklist((current) =>
                    current.filter((_, i) => i !== index),
                  );
                  touched();
                }}
              >
                حذف
              </button>
            </div>
          ))}
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => {
              setChecklist((current) => [...current, { title: "", done: false }]);
              touched();
            }}
          >
            + افزودن مورد به چک‌لیست
          </button>
        </div>
        <details
          open={Boolean(task?.parent || task?.prerequisite)}
          className={styles.details}
        >
          <summary>کار اصلی و پیش‌نیاز</summary>
          <div className={styles.pair}>
            <label>
              کار اصلی
              <select value={parent} onChange={(e) => setParent(e.target.value)}>
                <option value="">بدون کار اصلی</option>
                {relatedOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              پیش‌نیاز
              <select
                value={prerequisite}
                onChange={(e) => setPrerequisite(e.target.value)}
              >
                <option value="">بدون پیش‌نیاز</option>
                {relatedOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </details>
        <div className={styles.actions}>
          <button type="submit" className={styles.primaryBtn}>
            {task ? "ذخیرهٔ تغییرات" : "ثبت کار"}
          </button>
          {onCancel && (
            <button type="button" className={styles.ghostBtn} onClick={onCancel}>
              انصراف
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */
type View = "mine" | "board" | "list" | "calendar" | "report";
const viewLabels: Record<View, string> = {
  mine: "کارهای من",
  board: "تابلو",
  list: "فهرست",
  calendar: "تقویم",
  report: "گزارش افراد",
};

export function Tasks({ center }: { center: string }) {
  const softReload = useSoftReload();
  const root = "/api/centers/" + encodeURIComponent(center) + "/tasks";
  const [data, setData] = useState<Workspace | null>(null);
  const [view, setView] = useState<View>("board");
  const [query, setQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [personFilter, setPersonFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [presetDue, setPresetDue] = useState("");
  const [returnFor, setReturnFor] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [dragId, setDragId] = useState("");
  const [dragOverCol, setDragOverCol] = useState("");
  const selected = useSearchParams().get("task");
  const task = data?.items.find((t) => t.id === selected) || null;
  const pending = useRef<{ body: string; requestId: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    const controller = new AbortController();
    api<Workspace>(root, { signal: controller.signal })
      .then((value) => setData(normalize(value)))
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [root]);
  useEffect(() => {
    setEditing(false);
    setError("");
    setDirty(false);
    setReturnFor("");
    setReturnReason("");
    heading.current?.focus();
  }, [selected]);

  function open(id: string) {
    if (dirty && !confirm("تغییرات ذخیره‌نشده کنار گذاشته شوند؟")) return;
    const url = new URL(location.href);
    if (id) url.searchParams.set("task", id);
    else url.searchParams.delete("task");
    window.history.pushState(null, "", url);
    setStatus("");
  }
  function newTask(due: string) {
    setPresetDue(due);
    open("new");
  }

  /** POST with an idempotent requestId: retrying the same body reuses it. */
  async function post(
    payload: Record<string, unknown>,
    success: string,
  ): Promise<{ id: string } | null> {
    if (busy) return null;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const body = JSON.stringify(payload);
      if (pending.current?.body !== body)
        pending.current = { body, requestId: crypto.randomUUID() };
      const result = await api<{ id: string }>(
        root,
        json("POST", { ...payload, requestId: pending.current.requestId }),
      );
      const next = await api<Workspace>(root);
      setData(normalize(next));
      pending.current = null;
      setStatus(success);
      return result;
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "پاسخ دریافت نشد. برای پیگیری، دوباره ذخیره کنید."
          : (e as Error).message,
      );
      requestAnimationFrame(() =>
        document.getElementById("task-error")?.focus(),
      );
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function move(t: Task, to: Status, reason = "") {
    const result = await post(
      {
        action: "move",
        id: t.id,
        revision: t.revision,
        status: to,
        ...(reason ? { reason } : {}),
      },
      to === "done"
        ? "کار انجام‌شده ثبت شد."
        : to === "review"
          ? "کار برای بررسی ارسال شد."
          : to === "doing" && t.status === "review"
            ? "کار با دلیل برگشت داده شد."
            : "وضعیت کار به‌روز شد.",
    );
    if (result) {
      setReturnFor("");
      setReturnReason("");
    }
    return result;
  }
  function requestMove(t: Task, action: StageAction) {
    if (!data) return;
    if (action.needsReason) {
      setReturnFor(returnFor === t.id ? "" : t.id);
      setReturnReason("");
      return;
    }
    void move(t, action.to);
  }
  function dropOnColumn(event: DragEvent, to: Status) {
    event.preventDefault();
    setDragOverCol("");
    if (!data) return;
    const id = event.dataTransfer.getData("text/plain") || dragId;
    const dragged = data.items.find((t) => t.id === id);
    setDragId("");
    if (!dragged) return;
    const guard = moveGuard(dragged, to, data.me, data.manager);
    if ("error" in guard) {
      if (guard.error) setError(guard.error);
      return;
    }
    if ("needsReason" in guard) {
      setReturnFor(dragged.id);
      setStatus("دلیل برگرداندن کار را در کارت آن بنویسید.");
      return;
    }
    void move(dragged, guard.to).then((result) => {
      if (result && guard.note) setStatus(guard.note);
    });
  }

  async function save(values: SaveValues) {
    const result = await post(
      {
        action: "save",
        id: task?.id || "",
        revision: task?.revision || 0,
        ...values,
      },
      task ? "تغییرات کار ذخیره شد." : "کار جدید ثبت شد.",
    );
    if (!result) return;
    setDirty(false);
    setEditing(false);
    if (result.id && result.id !== selected) {
      const url = new URL(location.href);
      url.searchParams.set("task", result.id);
      window.history.replaceState(null, "", url);
    }
    heading.current?.focus();
  }

  async function submitNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!task) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const payload: Record<string, unknown> = {
      action: "note",
      id: task.id,
      revision: task.revision,
      comment: String(fields.get("comment") || ""),
    };
    const file = fields.get("file");
    try {
      if (file instanceof File && file.size) {
        payload.filename = file.name;
        payload.attachment = await encodeFile(file);
      }
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    if (!String(payload.comment).trim() && !payload.attachment) {
      setError("یک یادداشت بنویسید یا فایل انتخاب کنید.");
      return;
    }
    const result = await post(payload, "یادداشت ثبت شد.");
    if (result) {
      form.reset();
      setDirty(false);
    }
  }

  async function toggleChecklist(t: Task, index: number, done: boolean) {
    await post(
      {
        action: "checklist",
        id: t.id,
        revision: t.revision,
        checklist: t.checklist.map((c, i) => ({
          title: c.title,
          done: i === index ? done : c.done,
        })),
      },
      "چک‌لیست به‌روز شد.",
    );
  }

  if (!data)
    return (
      <div role="status" className={styles.loading}>
        {error || "در حال دریافت کارها…"}{" "}
        {error && (
          <button type="button" onClick={() => softReload()}>
            تلاش دوباره
          </button>
        )}
      </div>
    );

  const { me, manager, today } = data;
  const stats = {
    active: data.items.filter((t) => t.status !== "done").length,
    dueToday: data.items.filter(
      (t) => t.status !== "done" && t.due === today,
    ).length,
    overdue: data.items.filter((t) => isLate(t, today)).length,
    awaiting: data.items.filter(
      (t) => t.status === "review" && t.approver === me && !!me,
    ).length,
  };
  const matchesSearch = (t: Task) =>
    !query.trim() ||
    [
      t.title,
      t.ownerName,
      t.category,
      t.approverName,
      ...t.collaborators.map((c) => c.name),
    ].some((value) => value && value.includes(query.trim()));
  const visible = data.items.filter(
    (t) =>
      matchesSearch(t) &&
      (priorityFilter === "all" || t.priority === priorityFilter) &&
      (personFilter === "all" ||
        t.owner === personFilter ||
        t.approver === personFilter ||
        t.collaborators.some((c) => c.id === personFilter)),
  );
  const calendarItems = data.items.filter(
    (t) =>
      matchesSearch(t) &&
      (priorityFilter === "all" || t.priority === priorityFilter),
  );
  const categories = [
    ...new Set(data.items.map((t) => t.category).filter(Boolean)),
  ].sort();
  const create = selected === "new" && manager;
  const editor = create || (!!task && editing);
  const title = create
    ? "کار جدید"
    : task?.title || (manager ? "مدیریت کارها" : "کارهای من");

  function returnForm(t: Task) {
    if (returnFor !== t.id) return null;
    return (
      <form
        className={styles.returnForm}
        onSubmit={(e) => {
          e.preventDefault();
          if (!returnReason.trim()) {
            setError("دلیل برگرداندن کار را بنویسید.");
            return;
          }
          void move(t, "doing", returnReason.trim());
        }}
      >
        <label>
          دلیل برگرداندن
          <textarea
            rows={2}
            maxLength={1000}
            value={returnReason}
            autoFocus
            placeholder="مثلاً فایل نهایی هنوز ضمیمه نشده است."
            onChange={(e) => setReturnReason(e.target.value)}
          />
        </label>
        <div className={styles.returnActions}>
          <button type="submit" className={styles.dangerBtn} disabled={busy}>
            برگرداندن کار
          </button>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => setReturnFor("")}
          >
            انصراف
          </button>
        </div>
      </form>
    );
  }

  function stageButtons(t: Task) {
    const actions = stageActions(t, me, manager);
    if (t.status === "review" && !actions.length)
      return (
        <p className={styles.awaitingNote}>
          منتظر تأیید {t.approverName || "مدیر"} است.
        </p>
      );
    if (!actions.length) return null;
    return (
      <div className={styles.stageActions}>
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            disabled={busy}
            className={
              action.kind === "primary"
                ? styles.primaryBtn
                : action.kind === "danger"
                  ? styles.dangerOutlineBtn
                  : styles.ghostBtn
            }
            aria-label={action.label + "، " + t.title}
            onClick={() => requestMove(t, action)}
          >
            {action.label}
          </button>
        ))}
      </div>
    );
  }

  function card(t: Task, draggable = false) {
    return (
      <article
        key={t.id}
        id={"task-" + t.id}
        className={styles.card}
        data-status={t.status}
        data-late={isLate(t, today)}
        draggable={draggable && !busy && (canWork(t, me, manager) || canApprove(t, me, manager))}
        onDragStart={(e) => {
          if (
            (e.target as HTMLElement).closest(
              "input,textarea,select,a,label,form",
            )
          ) {
            e.preventDefault();
            return;
          }
          setDragId(t.id);
          e.dataTransfer.setData("text/plain", t.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => {
          setDragId("");
          setDragOverCol("");
        }}
        onClick={(e) => {
          if (
            !(e.target as HTMLElement).closest(
              "button,input,textarea,select,a,label,form",
            )
          )
            open(t.id);
        }}
      >
        <Chips t={t} />
        <button
          type="button"
          className={styles.cardTitle}
          onClick={() => open(t.id)}
        >
          {t.title}
        </button>
        <Progress t={t} />
        {t.children > 0 && (
          <small className={styles.muted}>
            {count(t.completed)} از {count(t.children)} زیرکار انجام شده است.
          </small>
        )}
        {t.returnReason && t.status !== "done" && (
          <p className={styles.returnBanner}>برگشت داده شد: {t.returnReason}</p>
        )}
        <div className={styles.cardMeta}>
          <span data-late={isLate(t, today)}>{dueLabel(t, today)}</span>
          <Participants t={t} />
        </div>
        {stageButtons(t)}
        {returnForm(t)}
      </article>
    );
  }

  function groupedSections(
    groups: { key: string; label: string; items: Task[] }[],
    emptyText: string,
  ) {
    const nonEmpty = groups.filter((g) => g.items.length);
    if (!nonEmpty.length)
      return (
        <div className={styles.empty}>
          <h2>{emptyText}</h2>
          {(query || priorityFilter !== "all" || personFilter !== "all") && (
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={() => {
                setQuery("");
                setPriorityFilter("all");
                setPersonFilter("all");
              }}
            >
              پاک کردن فیلترها
            </button>
          )}
        </div>
      );
    return (
      <div className={styles.groups}>
        {nonEmpty.map((group) => (
          <section key={group.key} className={styles.group}>
            <h2>
              {group.label}
              <span className={styles.countBadge}>{count(group.items.length)}</span>
            </h2>
            <div className={styles.cardGrid}>
              {group.items.map((t) => card(t))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  const mineItems = visible.filter((t) => isMine(t, me));
  const byDue = (a: Task, b: Task) =>
    a.due.localeCompare(b.due) || a.dueTime.localeCompare(b.dueTime);

  return (
    <section className={styles.tasks} data-center={center}>
      {selected && (
        <button
          type="button"
          disabled={busy}
          className={styles.back}
          onClick={() => open("")}
        >
          → همهٔ کارها
        </button>
      )}
      <div className={styles.heading}>
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {!selected && (
            <p className={styles.subtitle}>
              {fullDayText(today)}
              {stats.dueToday > 0 &&
                " · " + count(stats.dueToday) + " کار امروز سررسید دارد"}
            </p>
          )}
        </div>
        {!selected && manager && (
          <button
            type="button"
            className={styles.primaryBtn + " " + styles.newBtn}
            onClick={() => newTask(today)}
          >
            + کار جدید
          </button>
        )}
        {task && manager && !editing && (
          <button
            type="button"
            disabled={busy}
            className={styles.primaryBtn}
            onClick={() => {
              if (dirty && !confirm("یادداشت ذخیره‌نشده کنار گذاشته شود؟"))
                return;
              setDirty(false);
              setEditing(true);
              setStatus("");
            }}
          >
            ویرایش کار
          </button>
        )}
      </div>
      {error && (
        <div
          id="task-error"
          role="alert"
          tabIndex={-1}
          className={styles.warning}
        >
          {error}{" "}
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => {
              if (
                !dirty ||
                confirm("با بازخوانی، تغییرات فرم کنار گذاشته شوند؟")
              )
                softReload();
            }}
          >
            بازخوانی
          </button>
        </div>
      )}
      {status && (
        <p role="status" className={styles.success}>
          {status}
        </p>
      )}

      {!selected ? (
        <>
          <div className={styles.stats} aria-label="خلاصهٔ کارها">
            <button type="button" onClick={() => setView("board")}>
              <strong>{count(stats.active)}</strong>
              <span>کار فعال</span>
            </button>
            <button
              type="button"
              data-tone="today"
              onClick={() => setView("mine")}
            >
              <strong>{count(stats.dueToday)}</strong>
              <span>سررسید امروز</span>
            </button>
            <button
              type="button"
              data-tone="late"
              onClick={() => setView("mine")}
            >
              <strong>{count(stats.overdue)}</strong>
              <span>معوق</span>
            </button>
            <button type="button" onClick={() => setView("mine")}>
              <strong>{count(stats.awaiting)}</strong>
              <span>منتظر تأیید من</span>
            </button>
          </div>
          <nav className={styles.views} aria-label="نمای کارها">
            {(Object.keys(viewLabels) as View[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => setView(key)}
              >
                {viewLabels[key]}
              </button>
            ))}
          </nav>
          {view !== "report" && (
            <div className={styles.tools}>
              <input
                type="search"
                aria-label="جست‌وجوی کار"
                placeholder="جست‌وجوی کار، مسئول یا برچسب…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                aria-label="فیلتر اولویت"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
              >
                <option value="all">همهٔ اولویت‌ها</option>
                {(Object.keys(priorities) as Priority[]).map((key) => (
                  <option key={key} value={key}>
                    {priorities[key]}
                  </option>
                ))}
              </select>
              {view !== "calendar" && (
                <select
                  aria-label="فیلتر افراد"
                  value={personFilter}
                  onChange={(e) => setPersonFilter(e.target.value)}
                >
                  <option value="all">همهٔ افراد</option>
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {view === "mine" &&
            groupedSections(
              [
                {
                  key: "today",
                  label: "امروز",
                  items: mineItems
                    .filter((t) => t.status !== "done" && t.due === today)
                    .sort(byDue),
                },
                {
                  key: "overdue",
                  label: "معوق",
                  items: mineItems.filter((t) => isLate(t, today)).sort(byDue),
                },
                {
                  key: "upcoming",
                  label: "پیش‌رو",
                  items: mineItems
                    .filter((t) => t.status !== "done" && t.due > today)
                    .sort(byDue),
                },
              ],
              data.items.length
                ? "کاری در این نما ندارید"
                : "هنوز کاری ثبت نشده است",
            )}
          {view === "board" && (
            <div className={styles.board}>
              {statusOrder.map((key) => {
                const column = visible
                  .filter((t) => t.status === key)
                  .sort(byDue);
                return (
                  <section
                    key={key}
                    className={styles.column}
                    data-status={key}
                    data-dragover={dragOverCol === key}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverCol(key);
                    }}
                    onDragLeave={() => setDragOverCol("")}
                    onDrop={(e) => dropOnColumn(e, key)}
                  >
                    <h2>
                      {states[key]}
                      <span className={styles.countBadge}>
                        {count(column.length)}
                      </span>
                    </h2>
                    {column.map((t) => card(t, true))}
                    {!column.length && (
                      <p className={styles.columnEmpty}>کاری نیست</p>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          {view === "list" &&
            groupedSections(
              statusOrder.map((key) => ({
                key,
                label: states[key],
                items: visible.filter((t) => t.status === key).sort(byDue),
              })),
              data.items.length ? "کاری پیدا نشد" : "هنوز کاری ثبت نشده است",
            )}
          {view === "calendar" && (
            <TaskCalendar
              items={calendarItems}
              events={data.events}
              today={today}
              me={me}
              manager={manager}
              people={data.people}
              busy={busy}
              open={open}
              onReschedule={(t, due) =>
                void post(
                  {
                    action: "reschedule",
                    id: t.id,
                    revision: t.revision,
                    due,
                  },
                  "موعد کار به " + dayText(due) + " منتقل شد.",
                )
              }
              onNewForDay={(due) => newTask(due)}
            />
          )}
          {view === "report" && (
            <TaskReport
              items={data.items}
              people={data.people}
              me={me}
              manager={manager}
              today={today}
            />
          )}
          {manager && (
            <button
              type="button"
              className={styles.fab}
              aria-label="کار جدید"
              onClick={() => newTask(today)}
            >
              +
            </button>
          )}
        </>
      ) : editor ? (
        <TaskEditor
          key={selected + (editing ? "-edit" : "-new")}
          task={task}
          people={data.people}
          items={data.items}
          categories={categories}
          presetDue={presetDue || today}
          busy={busy}
          onSave={(values) => void save(values)}
          onCancel={
            editing
              ? () => {
                  if (dirty && !confirm("تغییرات ذخیره‌نشده کنار گذاشته شوند؟"))
                    return;
                  setEditing(false);
                  setDirty(false);
                  setError("");
                }
              : undefined
          }
          onDirty={() => setDirty(true)}
        />
      ) : task ? (
        <div className={styles.detail} key={task.id}>
          <div className={styles.panel}>
            <Chips t={task} />
            <span className={styles.chip} data-status={task.status}>
              {states[task.status]}
            </span>
            {task.returnReason && task.status !== "done" && (
              <p className={styles.returnBanner} role="note">
                این کار برگشت داده شد: {task.returnReason}
              </p>
            )}
            {task.blocked && (
              <p className={styles.warning}>
                برای شروع، پیش‌نیاز این کار باید انجام شود.
              </p>
            )}
            <Progress t={task} />
            <dl className={styles.metaGrid}>
              <div>
                <dt>مسئول</dt>
                <dd>
                  <Avatar name={task.ownerName} seed={task.owner} />{" "}
                  {task.ownerName}
                </dd>
              </div>
              {task.collaborators.length > 0 && (
                <div>
                  <dt>همکاران</dt>
                  <dd>
                    {task.collaborators.map((c) => (
                      <span key={c.id} className={styles.personInline}>
                        <Avatar name={c.name} seed={c.id} /> {c.name}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
              {(task.approverName || task.priority !== "normal") && (
                <div>
                  <dt>تأییدکننده</dt>
                  <dd>
                    {task.approver ? (
                      <>
                        <Avatar name={task.approverName} seed={task.approver} />{" "}
                        {task.approverName}
                      </>
                    ) : (
                      "مدیر"
                    )}
                  </dd>
                </div>
              )}
              <div>
                <dt>اولویت</dt>
                <dd>{priorities[task.priority]}</dd>
              </div>
              {task.category && (
                <div>
                  <dt>دسته</dt>
                  <dd>{task.category}</dd>
                </div>
              )}
              {task.startDate && (
                <div>
                  <dt>تاریخ شروع</dt>
                  <dd>{fullDayText(task.startDate)}</dd>
                </div>
              )}
              <div>
                <dt>موعد انجام</dt>
                <dd data-late={isLate(task, today)}>
                  {fullDayText(task.due)}
                  {task.dueTime &&
                    " · ساعت " + faDigits(task.dueTime.slice(0, 5))}
                  {isLate(task, today) && " · معوق"}
                </dd>
              </div>
            </dl>
            {task.description && (
              <p className={styles.description}>{task.description}</p>
            )}
            {task.children > 0 && (
              <p className={styles.muted}>
                {count(task.completed)} از {count(task.children)} زیرکار انجام
                شده است.
              </p>
            )}
            {data.items
              .filter(
                (t) =>
                  t.id === task.parent ||
                  t.id === task.prerequisite ||
                  t.parent === task.id,
              )
              .map((t) => (
                <button
                  type="button"
                  className={styles.related}
                  key={t.id}
                  onClick={() => open(t.id)}
                >
                  {t.id === task.parent
                    ? "کار اصلی"
                    : t.id === task.prerequisite
                      ? "پیش‌نیاز"
                      : "زیرکار"}{" "}
                  · {t.title} · {states[t.status]}
                </button>
              ))}
            {task.checklist.length > 0 && (
              <div className={styles.fieldBlock}>
                <span className={styles.fieldLabel}>
                  چک‌لیست ({count(progressOf(task))}٪)
                </span>
                {task.checklist.map((item, index) => (
                  <label key={item.id || index} className={styles.checkLabel}>
                    <input
                      type="checkbox"
                      checked={item.done}
                      disabled={busy || !canWork(task, me, manager)}
                      onChange={(e) =>
                        void toggleChecklist(task, index, e.target.checked)
                      }
                    />
                    <span data-done={item.done}>{item.title}</span>
                  </label>
                ))}
              </div>
            )}
            <div className={styles.detailActions}>
              {stageButtons(task)}
              {returnForm(task)}
            </div>
          </div>
          <div className={styles.panel}>
            <h2>یادداشت‌ها و فایل‌ها</h2>
            {task.notes.map((note) => (
              <article key={note.revision} className={styles.note}>
                <strong>{note.author}</strong>
                <small>{date(note.createdAt)}</small>
                {note.comment && <p>{note.comment}</p>}
                {note.filename && (
                  <a
                    href={root + "/" + task.id + "/files/" + note.revision}
                    download
                  >
                    {note.filename}
                  </a>
                )}
              </article>
            ))}
            {!task.notes.length && (
              <p className={styles.muted}>هنوز یادداشتی ثبت نشده است.</p>
            )}
            <form
              onSubmit={(e) => void submitNote(e)}
              onChange={() => setDirty(true)}
              className={styles.noteForm}
            >
              <fieldset disabled={busy} className={styles.fieldset}>
                <label>
                  یادداشت جدید
                  <textarea name="comment" rows={3} maxLength={2000} />
                </label>
                <AttachmentPicker key={task.notes.length} />
                <div>
                  <button type="submit" className={styles.primaryBtn}>
                    ثبت یادداشت و پیوست
                  </button>
                </div>
              </fieldset>
            </form>
          </div>
        </div>
      ) : (
        <p className={styles.empty}>این کار در دسترس شما نیست.</p>
      )}
    </section>
  );
}
