"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { normalizeDigits } from "../../lib/locale";
import { persian } from "../../lib/persian-date";
import { api, json } from "../notifications/types";
import "./academy.css";

type Course = { id: string; offeringId: string; code: string; title: string; teacher: string; startsOn: string; endsOn: string; capacity: number; students: number; fee: number; sessionCount: number; sessionFee: number };
type Enrollment = { id: string; student: string; name: string; fee: number; discount: number; paid: number };
type Person = { username: string; name: string };
type Session = { id: string; date: string; startMinute: number; endMinute: number; students: number; state: string };
const root = "/api/centers/academy/academy/courses";
const workspace = "/workspace/academy";
const money = (rial: number) => (rial / 10).toLocaleString("fa-IR") + " تومان";
const number = (value: string) => Number(normalizeDigits(value).replace(/[٬,\s]/g, ""));
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutes = (value: string) => { const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute; };
function errorText(error: unknown) { return error instanceof Error ? error.message : "ثبت اطلاعات انجام نشد."; }

export function AcademyCourses({ grants }: { grants: string[] }) {
  const canCreate = grants.includes("education.manage");
  const canEnroll = grants.includes("enrollment.manage") && grants.includes("tuition.manage");
  const canSchedule = canCreate && grants.includes("calendar.publications.publish");
  const [courses, setCourses] = useState<Course[]>([]);
  const [selected, setSelected] = useState("");
  const [roster, setRoster] = useState<Enrollment[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [teacher, setTeacher] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [capacity, setCapacity] = useState("20");
  const [length, setLength] = useState("90");
  const [sessionCount, setSessionCount] = useState("12");
  const [sessionFee, setSessionFee] = useState("");
  const [teacherSearch, setTeacherSearch] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [teachers, setTeachers] = useState<Person[]>([]);
  const [students, setStudents] = useState<Person[]>([]);
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const enrollmentRequest = useRef<{ key: string; id: string } | null>(null);
  const [discount, setDiscount] = useState("0");
  const [sessionDate, setSessionDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:30");
  useEffect(() => { if (canCreate) api<Person[]>(`/api/centers/academy/academy/people?role=teacher&q=${encodeURIComponent(teacherSearch)}`).then(setTeachers).catch(() => setTeachers([])); }, [canCreate, teacherSearch]);
  useEffect(() => { if (canEnroll) api<Person[]>(`/api/centers/academy/academy/people?role=student&q=${encodeURIComponent(studentSearch)}`).then(setStudents).catch(() => setStudents([])); }, [canEnroll, studentSearch]);
  const current = courses.find((course) => course.id === selected);
  const reload = useCallback(async () => {
    const data = await api<Course[]>(root);
    setCourses(data);
    setSelected((old) => data.some((course) => course.id === old) ? old : data[0]?.id || "");
  }, []);
  useEffect(() => {
    let active = true;
    api<Course[]>(root).then((data) => {
      if (!active) return;
      setCourses(data);
      setSelected(data[0]?.id || "");
    }).catch((e) => { if (active) setError(errorText(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!selected) { setRoster([]); setSessions([]); return; }
    let active = true;
    Promise.all([api<Enrollment[]>(`${root}/${selected}/enrollments`), api<Session[]>(`${root}/${selected}/sessions`)]).then(([people, lessons]) => {
      if (active) { setRoster(people); setSessions(lessons); }
    }).catch((e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [selected]);
  async function createCourse(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    const count = number(sessionCount), price = number(sessionFee), amount = count * price, seats = number(capacity), duration = number(length);
    if (!startsOn || !endsOn || startsOn >= endsOn || !Number.isInteger(amount) || amount <= 0 || !Number.isInteger(seats) || !Number.isInteger(duration) || !Number.isInteger(count) || count < 1 || !Number.isInteger(price) || price < 1) {
      setError("تاریخ‌ها، ظرفیت، طول جلسه و شهریه را بررسی کنید."); return;
    }
    setBusy(true);
    try {
      const course = await api<Course>(root, json("POST", { requestId: crypto.randomUUID(), code: code.trim(), title: title.trim(), teacher: teacher.trim(), startsOn, endsOn, capacity: seats, sessionMinutes: duration, totalMinutes: count * duration, sessionCount: count, sessionFee: price * 10, fee: amount * 10 }));
      await reload(); setSelected(course.id); setCode(""); setTitle(""); setSessionFee("");
      setNotice("دوره و پروندهٔ مربی ساخته شد.");
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function enroll(event: FormEvent) {
    event.preventDefault(); if (!current) return;
    setError(""); setNotice("");
    const amount = number(discount);
    if (!Number.isInteger(amount) || amount < 0 || amount * 10 >= current.fee) { setError("تخفیف باید کمتر از شهریهٔ دوره باشد."); return; }
    setBusy(true);
    try {
      if (!selectedStudents.length || selectedStudents.length > current.capacity - current.students) { setError("کارآموزان انتخابی یا ظرفیت دوره را بررسی کنید."); return; }
      const key = `${current.id}:${[...selectedStudents].sort().join(",")}:${amount}`;
      if (enrollmentRequest.current?.key !== key) enrollmentRequest.current = { key, id: crypto.randomUUID() };
      await api<Enrollment[]>(`${root}/${current.id}/enrollments/bulk`, json("POST", { requestId: enrollmentRequest.current.id, students: selectedStudents, discount: amount * 10 }));
      setRoster(await api<Enrollment[]>(`${root}/${current.id}/enrollments`));
      await reload(); enrollmentRequest.current = null; setSelectedStudents([]); setDiscount("0"); setNotice("کارآموزان ثبت شدند و صورتحساب دوره صادر شد.");
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function addSession(event: FormEvent) {
    event.preventDefault(); if (!current) return;
    setError(""); setNotice(""); setBusy(true);
    try {
      await api<Session>(`${root}/${current.id}/sessions`, json("POST", { requestId: crypto.randomUUID(), date: sessionDate, startMinute: minutes(startTime), endMinute: minutes(endTime) }));
      setSessions(await api<Session[]>(`${root}/${current.id}/sessions`));
      setNotice("جلسه و فهرست قطعی حضور کارآموزان ثبت شد.");
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return <div className="academy-courses">
    {error && <p role="alert" className="academy-feedback academy-error">{error}</p>}
    {notice && <p role="status" className="academy-feedback academy-success">{notice}</p>}
    {canCreate && <details className="academy-panel"><summary>تعریف دورهٔ تازه</summary>
      <form className="academy-form" onSubmit={createCourse}>
        <label>کد دوره<input required maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} placeholder="مثلاً DESIGN-01" /></label>
        <label>عنوان دوره<input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً طراحی لباس" /></label>
        <label>مربی دوره<input type="search" value={teacherSearch} onChange={(e) => setTeacherSearch(e.target.value)} placeholder="جست‌وجوی مربی" /><select required value={teacher} onChange={(e) => setTeacher(e.target.value)}><option value="">انتخاب مربی</option>{teachers.map((person) => <option key={person.username} value={person.username}>{person.name} · {person.username}</option>)}</select></label>
        <PersianDateField label="شروع دوره" value={startsOn} onChange={setStartsOn} />
        <PersianDateField label="پایان دوره" value={endsOn} onChange={setEndsOn} min={startsOn || undefined} />
        <label>ظرفیت<input required inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} /></label>
        <label>طول معمول جلسه (دقیقه)<input required inputMode="numeric" value={length} onChange={(e) => setLength(e.target.value)} /></label>
        <label>تعداد جلسات<input required inputMode="numeric" value={sessionCount} onChange={(e) => setSessionCount(e.target.value)} /></label>
        <label>هزینهٔ هر جلسه (تومان)<input required inputMode="numeric" value={sessionFee} onChange={(e) => setSessionFee(e.target.value)} /></label>
        <p className="academy-help">شهریهٔ دوره: {Number.isFinite(number(sessionCount) * number(sessionFee)) ? (number(sessionCount) * number(sessionFee)).toLocaleString("fa-IR") : "۰"} تومان</p>
        <p className="academy-help">ابتدا حساب مربی را با نقش دبیر در <Link href={workspace + "/members"}>کاربران و دسترسی</Link> بسازید. این نقش فقط قرارداد داخلی سامانه است.</p>
        <button className="academy-primary" disabled={busy}>ثبت دوره</button>
      </form>
    </details>}
    <section className="academy-panel"><h2>دوره‌ها</h2>
      {loading ? <p>در حال دریافت دوره‌ها…</p> : !courses.length ? <p>هنوز دوره‌ای در ماهور ثبت نشده است.</p> : <div className="academy-course-list">{courses.map((course) => <button key={course.id} type="button" className={course.id === selected ? "academy-course selected" : "academy-course"} onClick={() => { setSelected(course.id); setError(""); setNotice(""); }} aria-pressed={course.id === selected}>
        <strong>{course.title}</strong><span>مربی: {course.teacher}</span><span>{persian(course.startsOn)} تا {persian(course.endsOn)}</span><span>{course.students.toLocaleString("fa-IR")} / {course.capacity.toLocaleString("fa-IR")} کارآموز</span><span>{course.sessionCount.toLocaleString("fa-IR")} جلسه × {money(course.sessionFee)} = {money(course.fee)}</span>
      </button>)}</div>}
    </section>
    {current && <>
      <nav className="academy-actions" aria-label="عملیات دوره"><Link href={`${workspace}/classroom/${current.offeringId}`}>تمرین و دفتر نمره</Link><Link href={`${workspace}/classroom/${current.offeringId}?tab=register&registerMode=attendance`}>دفتر حضور دوره</Link><Link href={`${workspace}/tuition`}>شهریه و پرداخت‌ها</Link></nav>
      <section className="academy-panel"><h2>کارآموزان {current.title}</h2>
        {canEnroll && <form className="academy-form academy-inline" onSubmit={enroll}>
          <div className="academy-picker"><label>جست‌وجوی کارآموز<input type="search" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} /></label><div className="academy-people">{students.filter((person) => !roster.some((entry) => entry.student === person.username)).map((person) => <label key={person.username}><input type="checkbox" checked={selectedStudents.includes(person.username)} onChange={(e) => setSelectedStudents((values) => e.target.checked ? [...values, person.username] : values.filter((v) => v !== person.username))} />{person.name} · {person.username}</label>)}</div><small>{selectedStudents.length.toLocaleString("fa-IR")} کارآموز انتخاب شده</small></div>
          <label>تخفیف (تومان)<input inputMode="numeric" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
          <button className="academy-primary" disabled={busy || current.students >= current.capacity}>ثبت‌نام و صدور شهریه</button>
          <p className="academy-help">حساب کارآموز را ابتدا در <Link href={workspace + "/members"}>کاربران و دسترسی</Link> با نقش هنرجو بسازید. دسترسی والدین از بخش <Link href={workspace + "/guardians"}>اولیا</Link> تعیین می‌شود.</p>
        </form>}
        {!roster.length ? <p>هنوز کارآموزی ثبت نشده است.</p> : <div className="academy-table-wrap"><table><thead><tr><th>کارآموز</th><th>شناسه</th><th>شهریهٔ خالص</th><th>دریافتی</th><th>صورتحساب</th></tr></thead><tbody>{roster.map((person) => <tr key={person.id}><td>{person.name}</td><td dir="ltr">{person.student}</td><td>{money(person.fee - person.discount)}</td><td>{money(person.paid)}</td><td><Link href={`${workspace}/tuition?enrollment=${person.id}`}>مشاهده</Link></td></tr>)}</tbody></table></div>}
      </section>
      <section className="academy-panel"><h2>جلسات دوره</h2>
        {canSchedule && <form className="academy-form academy-inline" onSubmit={addSession}>
          <PersianDateField label="تاریخ جلسه" value={sessionDate} onChange={setSessionDate} min={current.startsOn} max={current.endsOn} />
          <label>ساعت آغاز<input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
          <label>ساعت پایان<input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
          <button className="academy-primary" disabled={busy || !roster.length}>ثبت جلسه</button>
          <p className="academy-help">فهرست حضور هنگام ثبت جلسه قطعی می‌شود؛ کارآموزان را پیش از ثبت جلسات آینده نام‌نویسی کنید.</p>
        </form>}
        {!sessions.length ? <p>هنوز جلسه‌ای ثبت نشده است.</p> : <div className="academy-table-wrap"><table><thead><tr><th>تاریخ</th><th>ساعت</th><th>کارآموزان</th><th>وضعیت</th><th>دفتر حضور</th></tr></thead><tbody>{sessions.map((session) => <tr key={session.id}><td>{persian(session.date)}</td><td dir="ltr">{clock(session.startMinute)}–{clock(session.endMinute)}</td><td>{session.students.toLocaleString("fa-IR")}</td><td>{session.state === "scheduled" ? "برنامه‌ریزی‌شده" : "لغوشده"}</td><td><Link href={`${workspace}/attendance/${session.id}`}>باز کردن</Link></td></tr>)}</tbody></table></div>}
      </section>
    </>}
  </div>;
}
