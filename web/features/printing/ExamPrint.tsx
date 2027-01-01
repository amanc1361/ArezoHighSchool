"use client";
import "./printing.css";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { components } from "../identity/schema";
import { PrintBrandLogo, PrintWatermark } from "./PrintBrand";
import { PrintButton } from "./PrintButton";
import { PrintedQuestion } from "./PrintedQuestion";

type S = components["schemas"];
type Exam = S["ExamPreview"];
type Q = S["ExamQuestion"];
const fa = (n: number) => n.toLocaleString("fa");
const written = (q: Q) => ["essay", "short_answer", "file", "artwork"].includes(q.kind ?? "");
const choiceCount = (q: Q) => {
  if (q.kind === "single_choice" || q.kind === "multiple_choice")
    return (q.body as S["QuestionChoiceBody"] | undefined)?.options?.length || q.choices.length;
  return q.kind ? 0 : q.choices.length;
};
const defaultLines = (q: Q) => {
  const p = q.points100 / 100;
  return q.kind === "short_answer" ? Math.min(5, Math.max(2, Math.round(p * 2))) : Math.min(16, Math.max(3, Math.round(p * 2)));
};

type Settings = {
  title: string; subject: string; className: string; date: string; time: string; minutes: string;
  total: string; instructions: string; teacher: string; county: string; lined: boolean;
  answerSheet: boolean; lines: Record<string, number>; styles: Record<string, boolean>;
  margins: { top: number; right: number; bottom: number; left: number };
  show: Record<string, boolean>;
};
const SHOW_FIELDS: [string, string][] = [
  ["student", "نام و نام خانوادگی"], ["className", "نام کلاس"], ["teacher", "نام دبیر مربوطه"],
  ["date", "تاریخ"], ["time", "ساعت"], ["minutes", "مدت آزمون"], ["total", "بارم کل"],
  ["subject", "نام درس"], ["seat", "شمارهٔ صندلی"], ["instructions", "راهنمای آزمون"],
];

export function ExamPrint({ center, data, centerTitle, userName, roleTitle }: {
  center: string; data: Exam; centerTitle: string; userName: string; roleTitle: string;
}) {
  const mcqs = data.questions.map((q, i) => ({ q, i, n: choiceCount(q) })).filter((x) => x.n > 1);
  const subjects = [...new Set(data.questions.map((q) => q.subject).filter(Boolean))];
  const canEditTeacher = userName !== data.author;
  const initial: Settings = {
    title: data.content.title, subject: subjects.length === 1 ? subjects[0] : "",
    className: "", date: new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran" }).format(new Date()),
    time: "", minutes: String(data.content.minutes), total: String(data.points100 / 100),
    instructions: data.content.instructions || "", teacher: data.author, county: "",
    lined: true, answerSheet: mcqs.length > 0, lines: {}, styles: {},
    margins: { top: 12, right: 14, bottom: 14, left: 14 },
    show: { student: true, className: true, teacher: true, date: true, time: true, minutes: true, total: true, subject: true, seat: false, instructions: true },
  };
  const [s, setS] = useState<Settings>(initial);
  const key = `arezo.exam-print.${center}.${data.id}`;
  useEffect(() => {
    try { const raw = localStorage.getItem(key); if (raw) { const saved = JSON.parse(raw);
      setS({ ...initial, ...saved, margins: { ...initial.margins, ...saved.margins }, show: { ...initial.show, ...saved.show } }); } } catch { /* ignore */ }
    fetch(`/api/sites/${encodeURIComponent(center)}`).then((r) => r.ok ? r.json() : null)
      .then((d) => { const county = d?.content?.county; if (county) setS((v) => v.county ? v : { ...v, county }); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* ignore */ } }, [key, s]);
  const set = (patch: Partial<Settings>) => setS((v) => ({ ...v, ...patch }));
  const letters = ["الف", "ب", "ج", "د", "هـ", "و", "ز", "ح"];
  const writtenQs = useMemo(() => data.questions.map((q, i) => ({ q, i })).filter(({ q }) => written(q)), [data]);

  return <section>
    <div className="print-toolbar" data-no-print>
      <div><Link href={`/workspace/${encodeURIComponent(center)}/exams/${encodeURIComponent(data.id)}`}>بازگشت به آزمون</Link>
      <p>تنظیمات چاپ را اینجا تغییر دهید؛ پیش‌نمایش برگه همان لحظه به‌روز می‌شود و تنظیمات برای همین آزمون ذخیره می‌ماند.</p></div>
      <PrintButton key={data.id + ":" + data.revision} label="چاپ برگهٔ سؤال / ذخیرهٔ PDF" disabled={!data.questions.length} />
    </div>

    <form className="exam-print-settings" data-no-print onSubmit={(e) => e.preventDefault()}>
      <h2>تنظیمات سربرگ</h2>
      <div className="eps-grid">
        <label>عنوان آزمون<input value={s.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label>درس<input value={s.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="نام درس" /></label>
        <label>پایه / کلاس<input value={s.className} onChange={(e) => set({ className: e.target.value })} placeholder="مثلاً دهم ریاضی ۱" /></label>
        <label>تاریخ<input value={s.date} onChange={(e) => set({ date: e.target.value })} /></label>
        <label>ساعت<input value={s.time} onChange={(e) => set({ time: e.target.value })} placeholder="مثلاً ۸:۰۰" /></label>
        <label>نام شهرستان<input value={s.county} onChange={(e) => set({ county: e.target.value })} placeholder="از تنظیمات سایت خوانده می‌شود" /></label>
        <label>مدت (دقیقه)<input inputMode="numeric" value={s.minutes} onChange={(e) => set({ minutes: e.target.value })} /></label>
        <label>بارم کل<input inputMode="decimal" value={s.total} onChange={(e) => set({ total: e.target.value })} /></label>
        <label>نام دبیر{canEditTeacher ? "" : " (خودکار)"}
          <input value={s.teacher} disabled={!canEditTeacher} onChange={(e) => set({ teacher: e.target.value })}
            title={canEditTeacher ? "نام دبیر را دستی بنویسید" : "نام دبیر طراح آزمون به‌صورت خودکار نوشته شده است"} />
        </label>
        <label className="eps-wide">راهنمای آزمون<textarea rows={2} value={s.instructions} onChange={(e) => set({ instructions: e.target.value })} /></label>
      </div>
      {canEditTeacher && <p className="eps-hint">شما ({roleTitle}) طراح این آزمون نیستید؛ نام دبیر را دستی بنویسید. پیش‌فرض، نام طراح آزمون است.</p>}

      <h2>حاشیه‌های صفحه (میلی‌متر)</h2>
      <div className="eps-grid eps-margins">
        {([["top", "بالا"], ["right", "راست"], ["bottom", "پایین"], ["left", "چپ"]] as const).map(([k, label]) =>
          <label key={k}>حاشیهٔ {label}<input type="number" min={0} max={40} value={s.margins[k]}
            onChange={(e) => set({ margins: { ...s.margins, [k]: Math.max(0, Math.min(40, Number(e.target.value) || 0)) } })} /></label>)}
      </div>
      <h2>فیلدهای سربرگ</h2>
      <div className="eps-show">
        {SHOW_FIELDS.map(([k, label]) => <label key={k} className="eps-check">
          <input type="checkbox" checked={s.show[k] !== false}
            onChange={(e) => set({ show: { ...s.show, [k]: e.target.checked } })} /> {label}</label>)}
      </div>

      <h2>فضای پاسخ سؤال‌های تشریحی</h2>
      <label className="eps-check"><input type="checkbox" checked={s.lined} onChange={(e) => set({ lined: e.target.checked })} /> فضای پاسخ خط‌دار باشد (برداشتن تیک: فضای خالی)</label>
      {writtenQs.length ? <ul className="eps-lines">
        {writtenQs.map(({ q, i }) => <li key={q.id}>
          <span>سؤال {fa(i + 1)} · {fa(q.points100 / 100)} نمره</span>
          <label>تعداد خط<input type="number" min={0} max={40} value={s.lines[q.id] ?? defaultLines(q)}
            onChange={(e) => set({ lines: { ...s.lines, [q.id]: Math.max(0, Math.min(40, Number(e.target.value) || 0)) } })} /></label>
          <label>نوع فضا<select value={(s.styles[q.id] ?? s.lined) ? "lined" : "blank"}
            onChange={(e) => set({ styles: { ...s.styles, [q.id]: e.target.value === "lined" } })}>
            <option value="lined">خط‌دار</option><option value="blank">خالی</option></select></label>
        </li>)}
      </ul> : <p className="eps-hint">این آزمون سؤال تشریحی ندارد.</p>}

      {mcqs.length > 0 && <>
        <h2>پاسخنامهٔ تستی</h2>
        <label className="eps-check"><input type="checkbox" checked={s.answerSheet} onChange={(e) => set({ answerSheet: e.target.checked })} />
          پاسخنامهٔ تستی برای {fa(mcqs.length)} سؤال تستی در پایان برگه چاپ شود</label>
      </>}
      <button type="button" className="eps-reset" onClick={() => { setS(initial); try { localStorage.removeItem(key); } catch { /* ignore */ } }}>بازنشانی تنظیمات</button>
    </form>

    <style>{`@page arezo-questions { size: A4 portrait; margin: ${s.margins.top}mm ${s.margins.right}mm ${s.margins.bottom}mm ${s.margins.left}mm; @bottom-left { content: counter(page) " / " counter(pages); font-size: 8pt; } }`}</style>
    <article className="question-paper print-doc" data-print-document
      style={{ padding: `${s.margins.top}mm ${s.margins.right}mm ${s.margins.bottom}mm ${s.margins.left}mm` }}><PrintWatermark />
      <header className="paper-official">
        <div className="po-side">
          {s.show.student !== false && <p><span>نام و نام خانوادگی:</span><i className="po-blank" /></p>}
          {s.show.className !== false && <p><span>نام کلاس:</span><b>{s.className || "…………"}</b></p>}
          {s.show.seat && <p><span>شمارهٔ صندلی:</span><b>…………</b></p>}
          {s.show.teacher !== false && <p><span>نام دبیر مربوطه:</span><b>{s.teacher}</b></p>}
        </div>
        <div className="po-center">
          <PrintBrandLogo />
          <p className="po-org">آموزش و پرورش شهرستان {s.county || "…………"}</p>
          <p className="po-school">{centerTitle || "هنرستان آرزو"}</p>
          <h1 style={{ fontSize: "1.02rem", lineHeight: 1.7 }}>{s.title}{s.show.subject !== false && s.subject ? ` · درس ${s.subject}` : ""}</h1>
          {!data.publishedAt && <strong className="po-draft">پیش‌نویس · نسخهٔ {fa(data.revision)}</strong>}
        </div>
        <div className="po-side">
          {s.show.date !== false && <p><span>تاریخ:</span><b>{s.date}</b></p>}
          {s.show.time !== false && <p><span>ساعت:</span><b>{s.time || "…………"}</b></p>}
          {s.show.minutes !== false && <p><span>مدت آزمون:</span><b>{fa(Number(s.minutes)||0)} دقیقه</b></p>}
          {s.show.total !== false && <p><span>بارم کل:</span><b>{fa(Number(s.total)||0)} نمره</b></p>}
        </div>
      </header>
      {s.show.instructions !== false && s.instructions && <div className="paper-instructions paper-instructions-row"><strong>راهنما:</strong> <span className="paper-question-text">{s.instructions}</span></div>}
      {data.questions.map((q, index) => {
        const section = data.content.sections?.find((x) => x.questions.includes(q.id));
        const prev = data.questions[index - 1];
        const prevSection = prev ? data.content.sections?.find((x) => x.questions.includes(prev.id)) : undefined;
        return <div key={q.id}>
          {section && section.id !== prevSection?.id && <header className="paper-exam-section-heading"><h2>{section.title}</h2>{section.instructions && <p>{section.instructions}</p>}</header>}
          <PrintedQuestion question={q} index={index} answerLines={s.lines[q.id] ?? defaultLines(q)} lined={s.styles[q.id] ?? s.lined}
            imageBase={`/api/centers/${encodeURIComponent(center)}/exams/${encodeURIComponent(data.id)}/images/`} />
        </div>;
      })}
      {s.answerSheet && mcqs.length > 0 && <section className="paper-answer-sheet">
        <h2>پاسخنامهٔ تستی</h2>
        <p>نام و نام خانوادگی: ………………………… &nbsp; کلاس: {s.className || "………………"} &nbsp; شمارهٔ صندلی: ………………</p>
        <div className="pas-grid">{mcqs.map(({ i, n }) => <div className="pas-row" key={i}>
          <b>{fa(i + 1)}</b>{Array.from({ length: n }, (_, k) => <span className="pas-bubble" key={k}>{letters[k] ?? fa(k + 1)}</span>)}
        </div>)}</div>
      </section>}
      <footer>پایان سؤال‌ها{s.teacher && ` · دبیر: ${s.teacher}`}</footer>
    </article>
  </section>;
}
