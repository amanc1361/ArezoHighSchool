"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { normalizeDigits } from "../../lib/locale";
import { addDays, persian, todayGregorian } from "../../lib/persian-date";
import { api, json } from "../notifications/types";
import "./academy.css";

type CourseType = "group" | "semi_private" | "private";
type Course = {
  id: string; offeringId: string; code: string; title: string; teacher: string;
  startsOn: string; endsOn: string; capacity: number; students: number; fee: number;
  sessionCount: number; sessionFee: number; courseType: CourseType; archived: boolean;
  heldSessions: number; scheduledSessions: number; nextSessionDate: string;
  scheduleWeekdays: number[]; scheduleStartMinute: number; scheduleEndMinute: number;
};
type Overview = { activeCourses: number; trainees: number; sessionsThisWeek: number; outstanding: number; collected: number; credits: number };
type Trainee = {
  enrollmentId: string; student: string; name: string; courseId: string; courseTitle: string;
  courseType: CourseType; enrolledOn: string; remainingSessions: number; gross: number;
  discount: number; net: number; paid: number; credit: number; outstanding: number;
  paymentKind: string; nextDue: string; nextDueAmount: number;
};
type Person = { username: string; name: string };
type Session = {
  id: string; courseId: string; courseTitle: string; courseType: CourseType; date: string;
  startMinute: number; endMinute: number; students: number; state: string;
  isMakeup: boolean; remedy: string;
};
type Quote = {
  courseType: CourseType; enrolledOn: string; totalSessions: number; heldSessions: number;
  remainingSessions: number; sessionFee: number; gross: number; discountKind: string;
  discountValue: number; discountAmount: number; net: number; paymentKind: string;
  installments: { position: number; due: string; amount: number }[];
};

const root = "/api/centers/academy/academy/courses";
const academyRoot = "/api/centers/academy/academy";
const workspace = "/workspace/academy";
const typeLabel: Record<CourseType, string> = { group: "گروهی", semi_private: "نیمه‌خصوصی", private: "خصوصی" };
const weekdayLabel: Record<number, string> = { 6: "شنبه", 0: "یکشنبه", 1: "دوشنبه", 2: "سه‌شنبه", 3: "چهارشنبه", 4: "پنجشنبه", 5: "جمعه" };
const weekdayOrder = [6, 0, 1, 2, 3, 4, 5];
const money = (rial: number) => (rial / 10).toLocaleString("fa-IR") + " تومان";
const fa = (n: number) => n.toLocaleString("fa-IR");
const number = (value: string) => Number(normalizeDigits(value).replace(/[٬,\s]/g, ""));
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutes = (value: string) => { const [h, m] = value.split(":").map(Number); return h * 60 + m; };
const weekdayOf = (date: string) => weekdayLabel[new Date(date + "T12:00:00").getDay()] || "";
function errorText(error: unknown) { return error instanceof Error ? error.message : "ثبت اطلاعات انجام نشد."; }
function monthlyDues(from: string, count: number) {
  const base = new Date(from + "T12:00:00");
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(base); d.setMonth(d.getMonth() + i);
    return d.toISOString().slice(0, 10);
  });
}

type Tab = "courses" | "trainees" | "sessions" | "finance";

export function AcademyCourses({ grants }: { grants: string[] }) {
  const canCreate = grants.includes("education.manage");
  const canEnroll = grants.includes("enrollment.manage") && grants.includes("tuition.manage");
  const canSchedule = canCreate && grants.includes("calendar.publications.publish");
  const [tab, setTab] = useState<Tab>("courses");
  const [courses, setCourses] = useState<Course[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [allSessions, setAllSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | CourseType>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<"" | "create" | "edit" | "enroll">("");
  const today = todayGregorian();

  const reload = useCallback(async () => {
    const [courseData, overviewData, traineeData, sessionData] = await Promise.all([
      api<Course[]>(root),
      api<Overview>(`${academyRoot}/overview`).catch(() => null),
      api<Trainee[]>(`${academyRoot}/trainees`).catch(() => []),
      api<Session[]>(`${academyRoot}/sessions`).catch(() => []),
    ]);
    setCourses(courseData); setOverview(overviewData); setTrainees(traineeData); setAllSessions(sessionData);
    setSelected((old) => courseData.some((c) => c.id === old) ? old : courseData.find((c) => !c.archived)?.id || courseData[0]?.id || "");
  }, []);
  useEffect(() => {
    let active = true;
    reload().catch((e) => { if (active) setError(errorText(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  const current = courses.find((c) => c.id === selected);
  const visibleCourses = courses.filter((c) =>
    (showArchived || !c.archived) &&
    (typeFilter === "all" || c.courseType === typeFilter) &&
    (c.title.includes(search) || c.teacher.includes(search) || c.code.includes(search)));
  const stats = overview || {
    activeCourses: courses.filter((c) => !c.archived).length,
    trainees: new Set(trainees.map((t) => t.student)).size,
    sessionsThisWeek: allSessions.filter((s) => s.state === "scheduled" && s.date >= today && s.date <= addDays(today, 6)).length,
    outstanding: trainees.reduce((sum, t) => sum + t.outstanding, 0),
    collected: trainees.reduce((sum, t) => sum + t.paid, 0),
    credits: trainees.reduce((sum, t) => sum + t.credit, 0),
  };

  function flash(message: string) { setNotice(message); setError(""); }
  async function guard(run: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await run(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }

  return <div className="academy-courses">
    <section className="academy-stats" aria-label="نمای کلی آموزشگاه">
      <div className="academy-stat"><strong>{fa(stats.activeCourses)}</strong><span>دورهٔ فعال</span></div>
      <div className="academy-stat"><strong>{fa(stats.trainees)}</strong><span>کارآموز</span></div>
      <div className="academy-stat"><strong>{fa(stats.sessionsThisWeek)}</strong><span>جلسه این هفته</span></div>
      <div className="academy-stat"><strong>{money(stats.outstanding)}</strong><span>ماندهٔ شهریه</span></div>
    </section>

    <nav className="academy-tabs" role="tablist" aria-label="بخش‌های آموزشگاه ماهور">
      {([["courses", "دوره‌ها"], ["trainees", "کارآموزان"], ["sessions", "جلسات"], ["finance", "مالی"]] as [Tab, string][]).map(([key, label]) =>
        <button key={key} type="button" role="tab" aria-selected={tab === key}
          className={tab === key ? "academy-tab selected" : "academy-tab"}
          onClick={() => setTab(key)}>{label}</button>)}
    </nav>

    {error && <p role="alert" className="academy-feedback academy-error">{error}</p>}
    {notice && <p role="status" className="academy-feedback academy-success">{notice}</p>}
    {loading && <p className="academy-empty">در حال دریافت اطلاعات آموزشگاه…</p>}

    {!loading && tab === "courses" && <>
      <div className="academy-toolbar">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="جست‌وجوی دوره یا مربی" aria-label="جست‌وجوی دوره" />
        <div className="academy-segmented" role="group" aria-label="نوع دوره">
          {([["all", "همه"], ["group", "گروهی"], ["semi_private", "نیمه‌خصوصی"], ["private", "خصوصی"]] as const).map(([key, label]) =>
            <button key={key} type="button" className={typeFilter === key ? "selected" : ""} aria-pressed={typeFilter === key}
              onClick={() => setTypeFilter(key)}>{label}</button>)}
        </div>
        <label className="academy-check"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />بایگانی‌شده‌ها</label>
        {canCreate && <button type="button" className="academy-primary" onClick={() => setPanel(panel === "create" ? "" : "create")}>+ دورهٔ تازه</button>}
      </div>

      {panel === "create" && canCreate && <CourseForm mode="create" busy={busy}
        onClose={() => setPanel("")}
        onSubmit={(body) => guard(async () => {
          const course = await api<Course>(root, json("POST", body));
          await reload(); setSelected(course.id); setPanel("");
          flash("دوره ساخته شد؛ حالا کارآموز ثبت‌نام کنید و جلسات را بسازید.");
        })} />}
      {panel === "edit" && current && canCreate && <CourseForm mode="edit" course={current} busy={busy}
        onClose={() => setPanel("")}
        onArchive={(archived) => guard(async () => {
          await api(`${root}/${current.id}/archive`, json("POST", { archived }));
          await reload(); setPanel("");
          flash(archived ? "دوره بایگانی شد؛ ثبت‌نام و جلسهٔ تازه ندارد." : "دوره از بایگانی برگشت.");
        })}
        onSubmit={(body) => guard(async () => {
          await api(`${root}/${current.id}`, json("PATCH", body));
          await reload(); setPanel("");
          flash("دوره ویرایش شد؛ شهریهٔ تازه فقط برای ثبت‌نام‌های بعدی است.");
        })} />}
      {panel === "enroll" && current && canEnroll && <EnrollPanel course={current} busy={busy}
        enrolled={trainees.filter((t) => t.courseId === current.id).map((t) => t.student)}
        onClose={() => setPanel("")}
        onDone={async (message) => { await reload(); setPanel(""); flash(message); }}
        guard={guard} />}

      {!visibleCourses.length
        ? <p className="academy-empty">دوره‌ای با این مشخصات نیست. {canCreate && "با «دورهٔ تازه» اولین دوره را بسازید."}</p>
        : <div className="academy-grid">{visibleCourses.map((course) => {
          const running = !course.archived && course.startsOn <= today && today <= course.endsOn;
          const progress = course.sessionCount ? Math.min(100, Math.round(course.heldSessions / course.sessionCount * 100)) : 0;
          return <article key={course.id} className={course.id === selected ? "academy-card selected" : "academy-card"}>
            <div className="academy-badges">
              <span className="academy-badge type">{typeLabel[course.courseType]}</span>
              {course.archived
                ? <span className="academy-badge archived">بایگانی‌شده</span>
                : running && <span className="academy-badge running">در حال برگزاری</span>}
            </div>
            <h3>{course.title}</h3>
            <p className="academy-meta">مربی: {course.teacher}</p>
            <p className="academy-meta">
              {course.scheduleWeekdays.length
                ? course.scheduleWeekdays.map((d) => weekdayLabel[d]).join(" و ") +
                  (course.scheduleEndMinute ? ` · ${clock(course.scheduleStartMinute)} تا ${clock(course.scheduleEndMinute)}` : "")
                : `${persian(course.startsOn)} تا ${persian(course.endsOn)}`}
            </p>
            <p className="academy-meta">
              {course.courseType === "private"
                ? `یک کارآموز · جلسهٔ ${fa(Math.min(course.heldSessions + 1, course.sessionCount))} از ${fa(course.sessionCount)}`
                : `${fa(course.students)} از ${fa(course.capacity)} نفر ثبت‌نام کرده‌اند · جلسهٔ ${fa(Math.min(course.heldSessions + 1, course.sessionCount))} از ${fa(course.sessionCount)}`}
            </p>
            {course.nextSessionDate && !course.archived &&
              <p className="academy-meta">جلسهٔ بعدی: {weekdayOf(course.nextSessionDate)} {persian(course.nextSessionDate)}</p>}
            <div className="academy-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}
              aria-label={`پیشرفت دوره ${fa(progress)} درصد`}><span style={{ width: `${progress}%` }} /></div>
            <div className="academy-price">
              <span>{course.courseType === "private" ? "هر جلسه" : "شهریهٔ هر نفر"}</span>
              <strong>{money(course.courseType === "private" ? course.sessionFee : course.fee)}</strong>
            </div>
            <p className="academy-meta">{fa(course.sessionCount)} جلسه × {money(course.sessionFee)} برای هر نفر</p>
            <div className="academy-card-actions">
              <button type="button" className="academy-primary" onClick={() => { setSelected(course.id); setPanel("edit"); }}>مدیریت دوره</button>
              {!course.archived && canEnroll &&
                <button type="button" className="academy-secondary" disabled={course.students >= course.capacity}
                  onClick={() => { setSelected(course.id); setPanel("enroll"); }}>ثبت‌نام کارآموز</button>}
            </div>
          </article>;
        })}</div>}
    </>}

    {!loading && tab === "trainees" && <TraineesTab courses={courses} trainees={trainees} selected={selected}
      setSelected={setSelected} canEnroll={canEnroll}
      onEnroll={() => { setTab("courses"); setPanel("enroll"); }} />}
    {!loading && tab === "sessions" && <SessionsTab courses={courses} sessions={allSessions} selected={selected}
      setSelected={setSelected} canSchedule={canSchedule} busy={busy} guard={guard} reload={reload} flash={flash} today={today} />}
    {!loading && tab === "finance" && <FinanceTab courses={courses} trainees={trainees} stats={stats} />}
  </div>;
}

function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  return <fieldset className="academy-weekdays">
    <legend>روزهای برگزاری</legend>
    <div>{weekdayOrder.map((day) =>
      <label key={day} className={value.includes(day) ? "selected" : ""}>
        <input type="checkbox" checked={value.includes(day)}
          onChange={(e) => onChange(e.target.checked ? [...value, day] : value.filter((d) => d !== day))} />
        {weekdayLabel[day]}
      </label>)}</div>
  </fieldset>;
}

function CourseForm({ mode, course, busy, onClose, onSubmit, onArchive }: {
  mode: "create" | "edit"; course?: Course; busy: boolean; onClose: () => void;
  onSubmit: (body: Record<string, unknown>) => void;
  onArchive?: (archived: boolean) => void;
}) {
  const [code, setCode] = useState(course?.code || "");
  const [title, setTitle] = useState(course?.title || "");
  const [teacher, setTeacher] = useState("");
  const [teacherSearch, setTeacherSearch] = useState("");
  const [teachers, setTeachers] = useState<Person[]>([]);
  const [courseType, setCourseType] = useState<CourseType>(course?.courseType || "group");
  const [startsOn, setStartsOn] = useState(course?.startsOn || "");
  const [endsOn, setEndsOn] = useState(course?.endsOn || "");
  const [capacity, setCapacity] = useState(String(course?.capacity || 20));
  const [sessionCount, setSessionCount] = useState(String(course?.sessionCount || 12));
  const [sessionFee, setSessionFee] = useState(course ? String(course.sessionFee / 10) : "");
  const [weekdays, setWeekdays] = useState<number[]>(course?.scheduleWeekdays || []);
  const [startTime, setStartTime] = useState(course?.scheduleEndMinute ? clock(course.scheduleStartMinute) : "09:00");
  const [endTime, setEndTime] = useState(course?.scheduleEndMinute ? clock(course.scheduleEndMinute) : "10:30");
  const [localError, setLocalError] = useState("");
  useEffect(() => {
    if (mode !== "create") return;
    api<Person[]>(`${academyRoot}/people?role=teacher&q=${encodeURIComponent(teacherSearch)}`)
      .then(setTeachers).catch(() => setTeachers([]));
  }, [mode, teacherSearch]);
  function pickType(type: CourseType) {
    setCourseType(type);
    if (type === "private") setCapacity("1");
    else if (type === "semi_private" && (number(capacity) < 2 || number(capacity) > 5)) setCapacity("3");
    else if (type === "group" && number(capacity) < 2) setCapacity("20");
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const count = number(sessionCount), price = number(sessionFee), seats = number(capacity);
    if (!title.trim() || !startsOn || !endsOn || startsOn >= endsOn ||
      !Number.isInteger(count) || count < 1 || !Number.isInteger(price) || price < 1 || !Number.isInteger(seats)) {
      setLocalError("عنوان، تاریخ‌ها، تعداد جلسات و قیمت هر جلسه را بررسی کنید."); return;
    }
    if (courseType === "private" && seats !== 1) { setLocalError("دورهٔ خصوصی فقط یک کارآموز دارد."); return; }
    if (courseType === "semi_private" && (seats < 2 || seats > 5)) { setLocalError("ظرفیت نیمه‌خصوصی بین ۲ تا ۵ نفر است."); return; }
    if (courseType === "group" && seats < 2) { setLocalError("ظرفیت گروهی دست‌کم ۲ نفر است."); return; }
    const shared = {
      title: title.trim(), startsOn, endsOn, capacity: seats, courseType,
      sessionCount: count, sessionFee: price * 10,
      scheduleWeekdays: weekdays, scheduleStartMinute: minutes(startTime), scheduleEndMinute: minutes(endTime),
    };
    if (mode === "create") {
      if (!code.trim() || !teacher) { setLocalError("کد دوره و مربی را انتخاب کنید."); return; }
      onSubmit({ requestId: crypto.randomUUID(), code: code.trim(), teacher, fee: count * price * 10,
        sessionMinutes: Math.max(30, minutes(endTime) - minutes(startTime)), totalMinutes: count * Math.max(30, minutes(endTime) - minutes(startTime)), ...shared });
    } else onSubmit(shared);
  }
  return <section className="academy-panel">
    <div className="academy-panel-head">
      <h2>{mode === "create" ? "تعریف دورهٔ تازه" : `مدیریت دورهٔ ${course?.title}`}</h2>
      <button type="button" className="academy-ghost" onClick={onClose}>بستن</button>
    </div>
    {localError && <p role="alert" className="academy-feedback academy-error">{localError}</p>}
    <form className="academy-form" onSubmit={submit}>
      <div className="academy-segmented wide" role="group" aria-label="نوع دوره">
        {(Object.keys(typeLabel) as CourseType[]).map((type) =>
          <button key={type} type="button" className={courseType === type ? "selected" : ""} aria-pressed={courseType === type}
            onClick={() => pickType(type)}>{typeLabel[type]}</button>)}
      </div>
      <p className="academy-help">
        {courseType === "group" && "گروهی: شهریهٔ هر نفر = تعداد جلسات × قیمت هر جلسه."}
        {courseType === "semi_private" && "نیمه‌خصوصی (۲ تا ۵ نفر): قیمت هر جلسه برای هر نفر جداگانه تعیین می‌شود."}
        {courseType === "private" && "خصوصی (یک کارآموز): قیمت هر جلسه جدا محاسبه می‌شود و شهریه از جلسات باقی‌مانده به دست می‌آید."}
      </p>
      {mode === "create" && <label>کد دوره<input required maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} placeholder="مثلاً KONKUR-01" /></label>}
      <label>عنوان دوره<input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً کنکور هنر" /></label>
      {mode === "create" && <label>مربی دوره
        <input type="search" value={teacherSearch} onChange={(e) => setTeacherSearch(e.target.value)} placeholder="جست‌وجوی مربی" />
        <select required value={teacher} onChange={(e) => setTeacher(e.target.value)}>
          <option value="">انتخاب مربی</option>
          {teachers.map((person) => <option key={person.username} value={person.username}>{person.name} · {person.username}</option>)}
        </select></label>}
      {mode === "edit" && <label>مربی دوره<input value={course?.teacher || ""} disabled /></label>}
      <PersianDateField label="شروع دوره" value={startsOn} onChange={setStartsOn} />
      <PersianDateField label="پایان دوره" value={endsOn} onChange={setEndsOn} min={startsOn || undefined} />
      <label>ظرفیت (نفر)<input required inputMode="numeric" value={capacity} disabled={courseType === "private"}
        onChange={(e) => setCapacity(e.target.value)} /></label>
      <label>تعداد جلسات<input required inputMode="numeric" value={sessionCount} onChange={(e) => setSessionCount(e.target.value)} /></label>
      <label>قیمت هر جلسه برای هر نفر (تومان)<input required inputMode="numeric" value={sessionFee}
        onChange={(e) => setSessionFee(e.target.value)} placeholder="مثلاً ۴۰۰٬۰۰۰" /></label>
      <WeekdayPicker value={weekdays} onChange={setWeekdays} />
      <label>ساعت آغاز<input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
      <label>ساعت پایان<input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
      <p className="academy-help">شهریهٔ کامل هر نفر: {Number.isFinite(number(sessionCount) * number(sessionFee))
        ? (number(sessionCount) * number(sessionFee)).toLocaleString("fa-IR") : "۰"} تومان
        {mode === "create" && <> · حساب مربی را ابتدا در <Link href={workspace + "/members"}>کاربران و دسترسی</Link> با نقش دبیر بسازید.</>}
        {mode === "edit" && " · تغییر قیمت فقط برای ثبت‌نام‌های بعدی اعمال می‌شود؛ صورتحساب‌های صادرشده ثابت می‌مانند."}</p>
      <div className="academy-form-actions">
        <button className="academy-primary" disabled={busy}>{mode === "create" ? "ثبت دوره" : "ذخیرهٔ تغییرات"}</button>
        {mode === "edit" && course && onArchive &&
          <button type="button" className="academy-secondary" disabled={busy} onClick={() => onArchive(!course.archived)}>
            {course.archived ? "بازگردانی از بایگانی" : "بایگانی دوره"}</button>}
        {mode === "edit" && course && <>
          <Link className="academy-secondary academy-link-btn" href={`${workspace}/classroom/${course.offeringId}`}>تمرین و دفتر نمره</Link>
          <Link className="academy-secondary academy-link-btn" href={`${workspace}/classroom/${course.offeringId}?tab=register&registerMode=attendance`}>دفتر حضور</Link>
        </>}
      </div>
    </form>
  </section>;
}

function EnrollPanel({ course, enrolled, busy, onClose, onDone, guard }: {
  course: Course; enrolled: string[]; busy: boolean; onClose: () => void;
  onDone: (message: string) => Promise<void>;
  guard: (run: () => Promise<void>) => Promise<void>;
}) {
  const clampToday = todayGregorian() < course.startsOn ? course.startsOn
    : todayGregorian() > course.endsOn ? course.endsOn : todayGregorian();
  const [studentSearch, setStudentSearch] = useState("");
  const [students, setStudents] = useState<Person[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [enrolledOn, setEnrolledOn] = useState(clampToday);
  const [remainingOverride, setRemainingOverride] = useState("");
  const [discountKind, setDiscountKind] = useState<"none" | "percent" | "amount">("none");
  const [discountValue, setDiscountValue] = useState("");
  const [paymentKind, setPaymentKind] = useState<"cash" | "installments">("cash");
  const [installmentCount, setInstallmentCount] = useState("2");
  const [dueDates, setDueDates] = useState<string[]>([clampToday]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const requestRef = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    api<Person[]>(`${academyRoot}/people?role=student&q=${encodeURIComponent(studentSearch)}`)
      .then(setStudents).catch(() => setStudents([]));
  }, [studentSearch]);

  const terms = useMemo(() => ({
    enrolledOn,
    remainingSessions: remainingOverride ? number(remainingOverride) : 0,
    discountKind,
    discountValue: discountKind === "percent" ? Math.round(number(discountValue) * 100)
      : discountKind === "amount" ? number(discountValue) * 10 : 0,
    paymentKind,
    installmentCount: paymentKind === "installments" ? number(installmentCount) : 1,
    dueDates,
  }), [enrolledOn, remainingOverride, discountKind, discountValue, paymentKind, installmentCount, dueDates]);

  useEffect(() => {
    const count = paymentKind === "installments" ? Math.min(36, Math.max(2, number(installmentCount) || 2)) : 1;
    setDueDates((old) => {
      if (old.length === count && old[0] === enrolledOn) return old;
      const next = monthlyDues(enrolledOn, count);
      return next.map((due, i) => (i > 0 && old[i] && old[i] > next[i - 1] ? old[i] : due));
    });
  }, [paymentKind, installmentCount, enrolledOn]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api<Quote>(`${root}/${course.id}/tuition-quote`, json("POST", terms))
        .then((data) => { if (active) { setQuote(data); setQuoteError(""); } })
        .catch((e) => { if (active) { setQuote(null); setQuoteError(errorText(e)); } });
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [course.id, terms]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!picked.length || !quote) return;
    await guard(async () => {
      const key = `${course.id}:${[...picked].sort().join(",")}:${JSON.stringify(terms)}`;
      if (requestRef.current?.key !== key) requestRef.current = { key, id: crypto.randomUUID() };
      await api(`${root}/${course.id}/enrollments/bulk`, json("POST",
        { requestId: requestRef.current.id, students: picked, ...terms }));
      requestRef.current = null;
      await onDone(`${fa(picked.length)} کارآموز ثبت شد و صورتحساب شهریه با همین ریز محاسبه صادر شد.`);
    });
  }

  const capacityLeft = Math.max(0, course.capacity - course.students);
  return <section className="academy-panel academy-enroll">
    <header className="academy-enroll-head">
      <div>
        <p>ثبت‌نام کارآموز و صدور صورتحساب</p>
        <h2>{course.title}</h2>
        <div className="academy-enroll-chips">
          <span>{typeLabel[course.courseType]}</span>
          <span>مربی: {course.teacher}</span>
          <span>{fa(course.sessionCount)} جلسه</span>
          <span>ظرفیت باقی‌مانده: {fa(capacityLeft)} نفر</span>
        </div>
      </div>
      <button type="button" className="academy-enroll-close" onClick={onClose} aria-label="بستن">×</button>
    </header>
    <form className="academy-enroll-layout" onSubmit={submit}>
      <div className="academy-enroll-main">
        <section className="academy-enroll-step">
          <h3><b>۱</b> انتخاب کارآموز</h3>
          <label className="academy-enroll-search">جست‌وجوی کارآموز
            <input type="search" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="نام یا نام کاربری" /></label>
          <div className="academy-people">
            {students.filter((person) => !enrolled.includes(person.username)).map((person) => {
              const selectedPerson = picked.includes(person.username);
              return <label key={person.username} className={selectedPerson ? "selected" : ""}>
                <input type="checkbox" checked={selectedPerson}
                  onChange={(e) => setPicked((values) => e.target.checked ? [...values, person.username] : values.filter((v) => v !== person.username))} />
                <span className="academy-avatar">{person.name.trim().slice(0, 1)}</span>
                <span className="academy-person"><strong>{person.name}</strong><small>{person.username}</small></span>
                <span className="academy-checkmark">{selectedPerson ? "✓" : ""}</span>
              </label>; })}
            {!students.length && <p className="academy-help">کارآموزی پیدا نشد؛ حساب را در <Link href={workspace + "/members"}>کاربران و دسترسی</Link> با نقش هنرجو بسازید.</p>}
          </div>
          <p className="academy-enroll-count">{fa(picked.length)} کارآموز انتخاب شده است</p>
        </section>

        <section className="academy-enroll-step">
          <h3><b>۲</b> زمان و جلسات</h3>
          <div className="academy-enroll-fields">
            <PersianDateField label="تاریخ ثبت‌نام" value={enrolledOn} onChange={setEnrolledOn} min={course.startsOn} max={course.endsOn} />
            <label>جلسات باقی‌مانده (اختیاری)
              <input inputMode="numeric" value={remainingOverride} onChange={(e) => setRemainingOverride(e.target.value)}
                placeholder="خودکار محاسبه می‌شود" /></label>
          </div>
          <p className="academy-help">اگر خالی بماند، جلسات برگزار‌شده پیش از تاریخ ثبت‌نام خودکار کم می‌شود.</p>
        </section>

        <section className="academy-enroll-step">
          <h3><b>۳</b> تخفیف و پرداخت</h3>
          <div className="academy-enroll-fields">
            <div>
              <span className="academy-field-label">تخفیف</span>
              <div className="academy-segmented academy-segmented-full" role="group" aria-label="نوع تخفیف">
                {([["none", "بدون تخفیف"], ["percent", "درصدی"], ["amount", "مبلغی"]] as const).map(([key, label]) =>
                  <button key={key} type="button" className={discountKind === key ? "selected" : ""} aria-pressed={discountKind === key}
                    onClick={() => setDiscountKind(key)}>{label}</button>)}
              </div>
            </div>
            {discountKind !== "none"
              ? <label>{discountKind === "percent" ? "درصد تخفیف" : "مبلغ تخفیف (تومان)"}
                <input inputMode="numeric" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder={discountKind === "percent" ? "مثلاً ۱۰" : "مثلاً ۲۰۰٬۰۰۰"} /></label>
              : <div className="academy-enroll-note">تخفیفی اعمال نمی‌شود.</div>}
            <div>
              <span className="academy-field-label">روش پرداخت</span>
              <div className="academy-segmented academy-segmented-full two" role="group" aria-label="روش پرداخت">
                {([["cash", "نقدی"], ["installments", "اقساطی"]] as const).map(([key, label]) =>
                  <button key={key} type="button" className={paymentKind === key ? "selected" : ""} aria-pressed={paymentKind === key}
                    onClick={() => setPaymentKind(key)}>{label}</button>)}
              </div>
            </div>
            {paymentKind === "installments"
              ? <label>تعداد اقساط
                <input inputMode="numeric" value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} /></label>
              : <div className="academy-enroll-note">پرداخت در یک مرحله انجام می‌شود.</div>}
          </div>
          <div className="academy-dues">
            {dueDates.map((due, i) =>
              <PersianDateField key={i} label={paymentKind === "cash" ? "سررسید پرداخت" : `سررسید قسط ${fa(i + 1)}`}
                value={due} onChange={(value) => setDueDates((old) => old.map((d, j) => j === i ? value : d))} />)}
          </div>
        </section>
      </div>

      <aside className="academy-quote" aria-live="polite">
        <div className="academy-quote-head">
          <span>محاسبهٔ شفاف شهریه</span>
          <small>برای هر کارآموز</small>
        </div>
        {quoteError && <p role="alert" className="academy-feedback academy-error">{quoteError}</p>}
        {!quote && !quoteError && <p className="academy-quote-loading">در حال محاسبه…</p>}
        {quote && <>
          <div className="academy-formula">
            <div><strong>{fa(quote.remainingSessions)}</strong><span>جلسهٔ باقی‌مانده</span></div>
            <i>×</i>
            <div><strong>{money(quote.sessionFee)}</strong><span>قیمت هر جلسه</span></div>
          </div>
          <dl>
            <div><dt>نوع دوره</dt><dd>{typeLabel[quote.courseType]}</dd></div>
            <div><dt>جلسات برگزار‌شده پیش از ثبت‌نام</dt><dd>{fa(quote.heldSessions)} جلسه</dd></div>
            <div><dt>جمع شهریه</dt><dd>{money(quote.gross)}</dd></div>
            <div className="discount"><dt>تخفیف{quote.discountKind === "percent" ? ` (${fa(quote.discountValue / 100)}٪)` : ""}</dt><dd>{quote.discountAmount ? `− ${money(quote.discountAmount)}` : money(0)}</dd></div>
          </dl>
          <div className="academy-quote-total">
            <span>قابل پرداخت</span>
            <strong>{money(quote.net)}</strong>
            {picked.length > 1 && <small>جمع {fa(picked.length)} کارآموز: {money(quote.net * picked.length)}</small>}
          </div>
          <h4>{quote.paymentKind === "cash" ? "پرداخت نقدی" : `اقساط (${fa(quote.installments.length)} قسط)`}</h4>
          <ul className="academy-installments">
            {quote.installments.map((plan) =>
              <li key={plan.position}><span>{quote.paymentKind === "cash" ? "پرداخت" : `قسط ${fa(plan.position)}`} · {persian(plan.due)}</span><strong>{money(plan.amount)}</strong></li>)}
          </ul>
          <p className="academy-help">شهریه فقط برای جلسات باقی‌مانده از تاریخ ثبت‌نام حساب می‌شود. غیبت کارآموز از شهریه کم نمی‌کند؛ اگر آموزشگاه جلسه‌ای را لغو کند، جلسهٔ جبرانی یا اعتبار شهریه ثبت می‌شود.</p>
        </>}
        <button className="academy-primary academy-enroll-submit" disabled={busy || !picked.length || !quote || picked.length > capacityLeft}>
          {picked.length ? `ثبت‌نام ${fa(picked.length)} کارآموز و صدور صورتحساب` : "ابتدا کارآموز را انتخاب کنید"}</button>
      </aside>
    </form>
  </section>;
}
function CoursePicker({ courses, selected, setSelected, label }: {
  courses: Course[]; selected: string; setSelected: (id: string) => void; label: string;
}) {
  return <label className="academy-course-picker">{label}
    <select value={selected} onChange={(e) => setSelected(e.target.value)}>
      <option value="">همهٔ دوره‌ها</option>
      {courses.map((course) => <option key={course.id} value={course.id}>
        {course.title} · {typeLabel[course.courseType]}{course.archived ? " (بایگانی)" : ""}</option>)}
    </select></label>;
}

function TraineesTab({ courses, trainees, selected, setSelected, canEnroll, onEnroll }: {
  courses: Course[]; trainees: Trainee[]; selected: string;
  setSelected: (id: string) => void; canEnroll: boolean; onEnroll: () => void;
}) {
  const rows = trainees.filter((t) => !selected || t.courseId === selected);
  const course = courses.find((c) => c.id === selected);
  return <section className="academy-panel">
    <div className="academy-panel-head">
      <h2>کارآموزان{course ? ` ${course.title}` : ""}</h2>
      {canEnroll && course && !course.archived &&
        <button type="button" className="academy-primary" onClick={onEnroll}>+ ثبت‌نام کارآموز</button>}
    </div>
    <div className="academy-toolbar">
      <CoursePicker courses={courses} selected={selected} setSelected={setSelected} label="دوره" />
    </div>
    {!rows.length ? <p className="academy-empty">هنوز کارآموزی در این دوره ثبت نشده است.</p> :
      <div className="academy-table-wrap"><table>
        <thead><tr><th>کارآموز</th><th>دوره</th><th>ثبت‌نام</th><th>جلسات باقی‌مانده</th><th>شهریهٔ خالص</th><th>دریافتی</th><th>مانده</th><th>صورتحساب</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.enrollmentId}>
          <td data-label="کارآموز">{row.name}<small dir="ltr">{row.student}</small></td>
          <td data-label="دوره">{row.courseTitle} <span className="academy-badge type">{typeLabel[row.courseType]}</span></td>
          <td data-label="ثبت‌نام">{persian(row.enrolledOn)}</td>
          <td data-label="جلسات باقی‌مانده">{fa(row.remainingSessions)} جلسه</td>
          <td data-label="شهریهٔ خالص">{money(row.net)}</td><td data-label="دریافتی">{money(row.paid)}</td>
          <td data-label="مانده">{row.outstanding ? money(row.outstanding) : "تسویه"}{row.credit > 0 && <small>اعتبار لغو: {money(row.credit)}</small>}</td>
          <td data-label="صورتحساب"><Link href={`${workspace}/tuition?enrollment=${row.enrollmentId}`}>مشاهده</Link></td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}

function SessionsTab({ courses, sessions, selected, setSelected, canSchedule, busy, guard, reload, flash, today }: {
  courses: Course[]; sessions: Session[]; selected: string; setSelected: (id: string) => void;
  canSchedule: boolean; busy: boolean;
  guard: (run: () => Promise<void>) => Promise<void>;
  reload: () => Promise<void>; flash: (message: string) => void; today: string;
}) {
  const course = courses.find((c) => c.id === selected) || courses.find((c) => !c.archived);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:30");
  const [singleDate, setSingleDate] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [reason, setReason] = useState("");
  const [remedy, setRemedy] = useState<"makeup" | "credit">("makeup");
  const [makeupDate, setMakeupDate] = useState("");
  const [makeupStart, setMakeupStart] = useState("09:00");
  const [makeupEnd, setMakeupEnd] = useState("10:30");
  useEffect(() => {
    if (!course) return;
    setWeekdays(course.scheduleWeekdays);
    setFromDate(today < course.startsOn ? course.startsOn : today);
    setToDate(course.endsOn);
    if (course.scheduleEndMinute) { setStartTime(clock(course.scheduleStartMinute)); setEndTime(clock(course.scheduleEndMinute)); }
  }, [course?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = sessions.filter((s) => !selected || s.courseId === selected);

  async function recurring(event: FormEvent) {
    event.preventDefault(); if (!course) return;
    await guard(async () => {
      const result = await api<{ created: Session[]; skipped: { date: string; reason: string }[] }>(
        `${root}/${course.id}/sessions/recurring`, json("POST", {
          requestId: crypto.randomUUID(), weekdays, fromDate, toDate,
          startMinute: minutes(startTime), endMinute: minutes(endTime) }));
      await reload();
      flash(`${fa(result.created.length)} جلسه ساخته شد.` +
        (result.skipped.length ? ` ${fa(result.skipped.length)} تاریخ رد شد: ${result.skipped.map((s) => persian(s.date)).join("، ")}` : ""));
    });
  }
  async function single(event: FormEvent) {
    event.preventDefault(); if (!course) return;
    await guard(async () => {
      await api(`${root}/${course.id}/sessions`, json("POST", {
        requestId: crypto.randomUUID(), date: singleDate,
        startMinute: minutes(startTime), endMinute: minutes(endTime) }));
      await reload(); flash("جلسه و فهرست قطعی حضور کارآموزان ثبت شد.");
    });
  }
  async function cancel(session: Session) {
    await guard(async () => {
      const result = await api<{ remedy: string; trainees: number; creditTotal: number }>(
        `${root}/${session.courseId}/sessions/${session.id}/cancel`, json("POST", {
          requestId: crypto.randomUUID(), reason: reason.trim(), remedy,
          makeupDate, makeupStartMinute: minutes(makeupStart), makeupEndMinute: minutes(makeupEnd) }));
      await reload(); setCancelId(""); setReason("");
      flash(result.remedy === "makeup"
        ? "جلسه لغو و جلسهٔ جبرانی برای کارآموزان ثبت شد."
        : `جلسه لغو شد و ${money(result.creditTotal)} اعتبار شهریه برای ${fa(result.trainees)} کارآموز ثبت شد.`);
    });
  }

  return <>
    <section className="academy-panel">
      <div className="academy-panel-head"><h2>جلسات</h2></div>
      <div className="academy-toolbar">
        <CoursePicker courses={courses} selected={selected} setSelected={setSelected} label="دوره" />
      </div>
      <p className="academy-policy">غیبت کارآموز از شهریه کم نمی‌کند و جلسهٔ جبرانی ندارد. اگر آموزشگاه جلسه‌ای را لغو کند، هنگام لغو «جلسهٔ جبرانی» یا «اعتبار شهریه» انتخاب می‌شود.</p>
      {canSchedule && course && !course.archived && <>
        <form className="academy-form" onSubmit={recurring}>
          <WeekdayPicker value={weekdays} onChange={setWeekdays} />
          <PersianDateField label="از تاریخ" value={fromDate} onChange={setFromDate} min={course.startsOn} max={course.endsOn} />
          <PersianDateField label="تا تاریخ" value={toDate} onChange={setToDate} min={fromDate || course.startsOn} max={course.endsOn} />
          <label>ساعت آغاز<input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
          <label>ساعت پایان<input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
          <div className="academy-form-actions">
            <button className="academy-primary" disabled={busy || !weekdays.length}>ساخت جلسات تکرارشونده</button>
          </div>
          <p className="academy-help">جلسات تا سقف تعداد جلسات دوره ({fa(course.sessionCount)} جلسه) ساخته می‌شوند؛ تاریخ‌های متداخل رد و گزارش می‌شوند. کارآموزان را پیش از ساخت جلسات آینده ثبت‌نام کنید تا در فهرست حضور باشند.</p>
        </form>
        <form className="academy-form academy-single" onSubmit={single}>
          <PersianDateField label="تاریخ جلسهٔ تکی" value={singleDate} onChange={setSingleDate} min={course.startsOn} max={course.endsOn} />
          <div className="academy-form-actions">
            <button className="academy-secondary" disabled={busy || !singleDate}>ثبت جلسهٔ تکی</button>
          </div>
        </form>
      </>}
    </section>
    <section className="academy-panel">
      {!rows.length ? <p className="academy-empty">هنوز جلسه‌ای ثبت نشده است.</p> :
        <ul className="academy-session-list">{rows.map((session) =>
          <li key={session.id} className={session.state === "cancelled" ? "cancelled" : ""}>
            <div className="academy-session-main">
              <strong>{weekdayOf(session.date)} {persian(session.date)}</strong>
              <span dir="ltr">{clock(session.startMinute)}–{clock(session.endMinute)}</span>
              <span>{session.courseTitle}</span>
              <span>{fa(session.students)} کارآموز</span>
              {session.isMakeup && <span className="academy-badge type">جبرانی</span>}
              {session.state === "cancelled"
                ? <span className="academy-badge archived">لغوشده{session.remedy === "credit" ? " · اعتبار شهریه" : session.remedy === "makeup" ? " · جبرانی دارد" : ""}</span>
                : <span className="academy-badge running">برنامه‌ریزی‌شده</span>}
            </div>
            <div className="academy-session-actions">
              <Link className="academy-secondary academy-link-btn" href={`${workspace}/attendance/${session.id}`}>دفتر حضور</Link>
              {canSchedule && session.state === "scheduled" && session.date >= today &&
                <button type="button" className="academy-ghost danger"
                  onClick={() => { setCancelId(cancelId === session.id ? "" : session.id); setMakeupDate(addDays(session.date, 7)); }}>
                  لغو از طرف آموزشگاه</button>}
            </div>
            {cancelId === session.id && <div className="academy-cancel">
              <label>دلیل لغو<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثلاً تعطیلی آموزشگاه" /></label>
              <div className="academy-segmented" role="group" aria-label="جبران لغو">
                {([["makeup", "جلسهٔ جبرانی"], ["credit", "اعتبار شهریه"]] as const).map(([key, label]) =>
                  <button key={key} type="button" className={remedy === key ? "selected" : ""} aria-pressed={remedy === key}
                    onClick={() => setRemedy(key)}>{label}</button>)}
              </div>
              {remedy === "makeup" && <>
                <PersianDateField label="تاریخ جلسهٔ جبرانی" value={makeupDate} onChange={setMakeupDate} />
                <label>ساعت آغاز<input type="time" value={makeupStart} onChange={(e) => setMakeupStart(e.target.value)} /></label>
                <label>ساعت پایان<input type="time" value={makeupEnd} onChange={(e) => setMakeupEnd(e.target.value)} /></label>
              </>}
              {remedy === "credit" && <p className="academy-help">ارزش خالص هر جلسه به‌عنوان اعتبار شهریه برای همهٔ کارآموزان این جلسه ثبت و از ماندهٔ شهریه کم می‌شود.</p>}
              <button type="button" className="academy-primary" disabled={busy || !reason.trim() || (remedy === "makeup" && !makeupDate)}
                onClick={() => cancel(session)}>ثبت لغو و {remedy === "makeup" ? "جبرانی" : "اعتبار"}</button>
            </div>}
          </li>)}</ul>}
    </section>
  </>;
}

function FinanceTab({ courses, trainees, stats }: {
  courses: Course[]; trainees: Trainee[];
  stats: { outstanding: number; collected: number; credits: number };
}) {
  const [courseId, setCourseId] = useState("");
  const rows = trainees.filter((t) => !courseId || t.courseId === courseId);
  return <>
    <section className="academy-stats finance" aria-label="خلاصهٔ مالی">
      <div className="academy-stat"><strong>{money(stats.outstanding)}</strong><span>ماندهٔ شهریه</span></div>
      <div className="academy-stat"><strong>{money(stats.collected)}</strong><span>دریافتی</span></div>
      <div className="academy-stat"><strong>{money(stats.credits)}</strong><span>اعتبار لغو جلسه</span></div>
    </section>
    <section className="academy-panel">
      <div className="academy-panel-head">
        <h2>شهریه و اقساط کارآموزان</h2>
        <Link className="academy-secondary academy-link-btn" href={`${workspace}/tuition`}>ثبت دریافت وجه</Link>
      </div>
      <div className="academy-toolbar">
        <CoursePicker courses={courses} selected={courseId} setSelected={setCourseId} label="دوره" />
      </div>
      {!rows.length ? <p className="academy-empty">صورتحسابی ثبت نشده است.</p> :
        <div className="academy-table-wrap"><table>
          <thead><tr><th>کارآموز</th><th>دوره</th><th>پرداخت</th><th>شهریهٔ خالص</th><th>دریافتی</th><th>اعتبار لغو</th><th>مانده</th><th>سررسید بعدی</th><th>صورتحساب</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.enrollmentId}>
            <td data-label="کارآموز">{row.name}</td>
            <td data-label="دوره">{row.courseTitle} <span className="academy-badge type">{typeLabel[row.courseType]}</span></td>
            <td data-label="پرداخت">{row.paymentKind === "installments" ? "اقساطی" : "نقدی"}</td>
            <td data-label="شهریهٔ خالص">{money(row.net)}{row.discount > 0 && <small>تخفیف {money(row.discount)}</small>}</td>
            <td data-label="دریافتی">{money(row.paid)}</td>
            <td data-label="اعتبار لغو">{row.credit ? money(row.credit) : "—"}</td>
            <td data-label="مانده">{row.outstanding ? money(row.outstanding) : "تسویه"}</td>
            <td data-label="سررسید بعدی">{row.nextDue ? `${persian(row.nextDue)} · ${money(row.nextDueAmount)}` : "—"}</td>
            <td data-label="صورتحساب"><Link href={`${workspace}/tuition?enrollment=${row.enrollmentId}`}>مشاهده</Link></td>
          </tr>)}</tbody>
        </table></div>}
      <p className="academy-help">اعتبار لغو جلسه فقط وقتی آموزشگاه جلسه را لغو کند ثبت می‌شود؛ غیبت کارآموز کسر یا اعتبار ندارد.</p>
    </section>
  </>;
}
