"use client";
import { ExamSteps } from "../exam-flow/Steps";
import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
import { kinds } from "../questions/formats";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { KeyFields } from "./KeyFields";
type S = components["schemas"];
export async function regradeRequest<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...(body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }) });
  if (!response.ok) {
    const message = (await response.json()).message;
    throw Object.assign(Error(message), { status: response.status });
  }
  return response.json();
}
export function RegradeEditor({ center, initial }: { center: string; initial: S["RegradeExam"] }) {
  const [selected,setSelected]=useState(0);
  const [exam, setExam] = useState(initial), [keys, setKeys] = useState<Record<string, S["QuestionStructuredKey"]>>({}),
    [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [message, setMessage] = useState(""),
    [uncertain, setUncertain] = useState(false), [stale, setStale] = useState(false), [lost, setLost] = useState(false);
  const pending = useRef<S["RegradeRequest"] | null>(null), feedback = useRef<HTMLParagraphElement>(null), router = useRouter();
  const reasonID = useId();
  const root = `/workspace/${encodeURIComponent(center)}/regrading`, api = `/api/centers/${encodeURIComponent(center)}/regrading/${encodeURIComponent(exam.examId)}`;
  const dirty = Object.keys(keys).length > 0 || reason.trim().length > 0;
  useUnsavedChanges(dirty, setMessage);
  function error(text: string) { setMessage(text); requestAnimationFrame(() => feedback.current?.focus()); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || stale) return;
    if (!pending.current) {
      const changes = Object.entries(keys).map(([questionId, key]) => ({ questionId, key }));
      if (!changes.length) { error("دست‌کم یک سؤال را برای اصلاح کلید انتخاب کنید."); return; }
      if (!reason.trim()) { error("دلیل اصلاح کلید را وارد کنید."); return; }
      const incomplete=exam.questions.findIndex((item)=>{
        const key=keys[item.question.id];if(!key)return false;
        const family=kinds[item.question.kind||"single_choice"].family;
        if(family==="choice")return !(key as S["QuestionChoiceKey"]).correct.length;
        if(family==="text")return (item.question.body as S["QuestionTextBody"]).parts.some((part)=>!(key as S["QuestionTextKey"]).accepted[part.id]?.some((text)=>text.trim()));
        if(family==="matching")return (item.question.body as S["QuestionMatchBody"]).left.some((part)=>!(key as S["QuestionMatchKey"]).pairs[part.id]);
        return false;
      });
      if(incomplete>=0){setSelected(incomplete);error("کلید سؤال "+(incomplete+1).toLocaleString("fa")+" کامل نیست؛ پاسخ صحیح را مشخص کنید.");return;}
      pending.current = { requestId: crypto.randomUUID(), expectedKeyVersion: exam.keyVersion, reason: reason.trim(), changes };
    }
    setBusy(true); setMessage("");
    try {
      const batch = await regradeRequest<S["RegradeBatch"]>(api + "/preview", pending.current);
      setKeys({}); setReason(""); pending.current = null; setUncertain(false);
      router.push(root + "/batches/" + batch.id);
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status && status < 500) {
        pending.current = null; setUncertain(false);
        if (status === 409) setStale(true);
        if ([401, 403, 404].includes(status)) setLost(true);
        error((e as Error).message);
      } else { setUncertain(true); error("تأیید پیش‌نمایش دریافت نشد. تغییرات حفظ شده‌اند؛ همان درخواست را دوباره ارسال کنید. هنوز نمره‌ای تغییر نکرده است."); }
    } finally { setBusy(false); }
  }
  async function reload() {
    if (dirty && !window.confirm("تغییرات کلید کنار گذاشته شوند و نسخهٔ جاری از سرور خوانده شود؟")) return;
    setBusy(true);
    try { const next = await regradeRequest<S["RegradeExam"]>(api); setExam(next); setSelected(0); setKeys({}); setReason(""); setStale(false); setUncertain(false); pending.current = null; setMessage("نسخهٔ جاری کلید خوانده شد."); }
    catch (e) { error((e as Error).message || "بازخوانی انجام نشد. تغییرات شما حفظ شده‌اند."); }
    finally { setBusy(false); }
  }
  if (lost) return <p role="alert">دسترسی به اصلاح کلید این آزمون قطع شده است. دوباره وارد مرکز شوید.</p>;
  const noCohort = exam.submitted < 1 || exam.submitted > exam.limit;
  return <div className="stack regrade-editor">
    <ExamSteps steps={["اصلاح کلید سؤال","بررسی اثر بر نمره‌ها","تأیید بازتصحیح"]} current={0}/>
    <section className="regrade-notice" aria-label="محدودهٔ بازتصحیح">
      <p>نسخهٔ کلید: {exam.keyVersion.toLocaleString("fa")} · پاسخ‌برگ تحویل‌شده: {exam.submitted.toLocaleString("fa")} · در حال پاسخ‌دادن: {exam.unsubmitted.toLocaleString("fa")}</p>
      <p>فقط کلید سؤال‌های عینی همین آزمون اصلاح می‌شود. صورت سؤال، بارم، روبریک دستی و نسخه‌های بانک سؤال ثابت می‌مانند. ساخت پیش‌نمایش نمره‌ها را تغییر نمی‌دهد.</p>
      {noCohort && <p role="status">برای این برش، تعداد پاسخ‌برگ تحویل‌شده باید بین ۱ و {exam.limit.toLocaleString("fa")} باشد.</p>}
    </section>
    <form className="stack" aria-label="اصلاح کلید آزمون" onSubmit={submit}>
      <div className="regrade-question-picker"><label>سؤال موردنظر<select value={selected} disabled={busy||uncertain||stale} onChange={(e)=>setSelected(Number(e.target.value))}>{exam.questions.map((item,index)=><option key={item.question.id} value={index}>سؤال {(index+1).toLocaleString("fa")} · {keys[item.question.id]?"انتخاب‌شده برای اصلاح · ":""}{item.question.prompt.slice(0,70)}</option>)}</select></label><p>{Object.keys(keys).length.toLocaleString("fa")} سؤال برای اصلاح انتخاب شده است.</p></div>
      <fieldset disabled={busy || uncertain || stale || noCohort} className="stack regrade-key-list">
        <legend className="visually-hidden">سؤال‌های عینی و کلید جدید</legend>
        {exam.questions.map((item, i) => i===selected?<section className="regrade-question" key={item.question.id}>
          <label className="regrade-check"><input type="checkbox" name={"include-" + item.question.id} checked={!!keys[item.question.id]} onChange={(e) => setKeys((old) => {
            const next = { ...old }; if (e.target.checked) next[item.question.id] = structuredClone(item.key); else delete next[item.question.id]; return next;
          })} /><span>اصلاح سؤال {(i + 1).toLocaleString("fa")} · {kinds[item.question.kind || "single_choice"].label}</span></label>
          <p className="marking-prose">{item.question.prompt}</p>
          {item.question.reference && <div className="regrade-reference"><strong>{item.question.reference.title}</strong><p className="marking-prose">{item.question.reference.text}</p>
            {item.question.reference.imageId && <img className="regrade-image" src={api + "/images/" + encodeURIComponent(item.question.reference.imageId)} alt={item.question.reference.alt || "تصویر مرجع مشترک سؤال"} />}
          </div>}
          {item.question.imageId && <img className="regrade-image" src={api + "/images/" + encodeURIComponent(item.question.imageId)} alt={item.question.alt || "تصویر سؤال"} />}
          {keys[item.question.id] && <KeyFields item={item} value={keys[item.question.id]} onChange={(key) => setKeys((old) => ({ ...old, [item.question.id]: key }))} />}
        </section>:null)}
        {!exam.questions.length && <p>سؤال عینی قابل بازتصحیح در این آزمون وجود ندارد.</p>}
        {exam.questions.length>1&&<div className="exam-flow-actions"><button type="button" className="exam-flow-secondary" disabled={selected===0} onClick={()=>setSelected((i)=>i-1)}>سؤال قبلی</button><button type="button" className="exam-flow-secondary" disabled={selected>=exam.questions.length-1} onClick={()=>setSelected((i)=>i+1)}>سؤال بعدی</button></div>}
        {!!Object.keys(keys).length&&<div className="regrade-selected-summary"><strong>سؤال‌های انتخاب‌شده:</strong>{exam.questions.map((item,index)=>keys[item.question.id]?<button type="button" className="exam-flow-secondary" key={item.question.id} onClick={()=>setSelected(index)}>سؤال {(index+1).toLocaleString("fa")}</button>:null)}</div>}
        <div className="stack"><label htmlFor={reasonID}>دلیل اصلاح کلید (الزامی)</label><textarea id={reasonID} name="reason" required maxLength={2000} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      </fieldset>
      <p ref={feedback} tabIndex={-1} role="status">{message}</p>
      <div className="regrade-actions">
        <button type="submit" disabled={busy || stale || noCohort || !exam.questions.length}>{busy ? "در حال دریافت پیش‌نمایش…" : uncertain ? "تکرار همان پیش‌نمایش" : "بررسی اثر تغییرات بر نمره‌ها"}</button>
        <button type="button" className="secondary-action" disabled={busy} onClick={reload}>کنارگذاشتن تغییرات و بازخوانی</button>
      </div>
    </form>
  </div>;
}
