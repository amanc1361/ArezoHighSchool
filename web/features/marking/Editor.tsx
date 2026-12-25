"use client";
import Link from "next/link";
import { ExamSteps } from "../exam-flow/Steps";
import { PrintButton } from "../printing/PrintButton";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { components } from "../identity/schema";
import { normalizeDigits } from "../../lib/locale";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { QuestionPreview } from "../questions/Preview";
import { ReportTable, points } from "./Report";
type S = components["schemas"];
function numeric(text: string, max: number) {
  const t = normalizeDigits(text).trim().replace("٫", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(t))
    throw Error(
      "نمرهٔ هر معیار را با حداکثر دو رقم اعشار وارد کنید؛ صفر را نیز صریح بنویسید.",
    );
  const value = Math.round(Number(t) * 100);
  if (value > max) throw Error("نمرهٔ معیار نمی‌تواند از بارم آن بیشتر باشد.");
  return value;
}
export function MarkingEditor({
  center,
  initial,
  reviewPermission = false,
}: {
  center: string;
  initial: S["MarkingSheet"];
  reviewPermission?: boolean;
}) {
  const firstId = (initial.tasks.find((t)=>initial.marks.find((m)=>m.questionId===t.question.id)?.score100==null) ?? initial.tasks[0])?.question.id ?? "";
  const firstMark = initial.marks.find((m) => m.questionId === firstId);
  const values = (criteria: Record<string, number> = {}) =>
    Object.fromEntries(
      Object.entries(criteria).map(([id, n]) => [id, String(n / 100)]),
    );
  const [sheet, V] = useState(initial),
    [selected, T] = useState(firstId),
    [stage,setStage]=useState<"grade"|"report">(initial.canGrade&&initial.tasks.length&&initial.preview.pending>0?"grade":"report"),
    [onlyPending,setOnlyPending]=useState(false),
    [reviewReason,setReviewReason]=useState(""),
    [scores, C] = useState<Record<string, string>>(() =>
      values(firstMark?.criteria),
    ),
    [feedback, F] = useState(firstMark?.feedback ?? ""),
    [reason, R] = useState(""),
    [releaseReason, P] = useState(""),
    [confirmed, Q] = useState(false),
    [busy, B] = useState(false),
    [dirty, D] = useState(false),
    [message, M] = useState(""),
    [stale, X] = useState(false),
    [uncertain, U] = useState(false),
    [discard, G] = useState(false),
    [lost, L] = useState(false),
    [published, Z] = useState<S["MarkingReport"] | null>(null);
  const api = `/api/centers/${encodeURIComponent(center)}/marking/${initial.id}`,
    pending = useRef<{ question: string; body: S["MarkingAssessment"]; advance?:boolean } | null>(
      null,
    ),
    publication = useRef<S["MarkingPublication"] | null>(null),
    reviewRequest = useRef<S["MarkingPublication"] | null>(null),
    inFlight = useRef(false),
    heading = useRef<HTMLHeadingElement>(null),
    reportHeading=useRef<HTMLHeadingElement>(null),
    error = useRef<HTMLParagraphElement>(null);
  const task = sheet.tasks.find((t) => t.question.id === selected),
    announce = useCallback((text: string) => M(text), []);
  useUnsavedChanges(
    (dirty ||
      Boolean(reason.trim()) ||
      Boolean(releaseReason.trim()) ||
      Boolean(reviewReason.trim()) ||
      uncertain) &&
      !lost,
    announce,
  );
  useEffect(() => {
    if(stage==="grade")heading.current?.focus();else reportHeading.current?.focus();
  }, [selected,stage]);
  function resetDraft(next: S["MarkingSheet"], id: string) {
    const m = next.marks.find((m) => m.questionId === id);
    C(values(m?.criteria));
    F(m?.feedback ?? "");
    R("");
    D(false);
    G(false);
  }
  function install(next: S["MarkingSheet"]) {
    V(next);
    resetDraft(next, selected);
  }
  function choose(id: string) {
    if(busy||dirty||reason.trim()||uncertain||stale||reviewReason.trim())return;
    T(id);
    resetDraft(sheet, id);
  }
  function edit() {
    D(true);
    Q(false);
    M("");
  }
  async function request(url: string, init?: RequestInit) {
    const r = await fetch(url, { cache: "no-store", signal:AbortSignal.timeout(30000), ...init });
    if (!r.ok) {
      if ([401, 403, 404].includes(r.status)) L(true);
      if (r.status === 409) X(true);
      const e = Error((await r.json()).message) as Error & { status: number };
      e.status = r.status;
      throw e;
    }
    return r;
  }
  async function save(e: FormEvent|null, advance=false) {
    e?.preventDefault();
    if (!task || inFlight.current || stale || reviewReason.trim() || publication.current || reviewRequest.current) return;
    let cmd = pending.current;
    try {
      if (!cmd) {
        const parsed = Object.fromEntries(
          task.rubric.criteria.map((c) => [
            c.id,
            numeric(scores[c.id] ?? "", c.points100),
          ]),
        );
        const previous=sheet.marks.find((m)=>m.questionId===selected);
        if (previous?.score100!=null && !reason.trim()) throw Error("دلیل اصلاح نمره را وارد کنید.");
        cmd = {
          question: selected,
          advance,
          body: {
            requestId: crypto.randomUUID(),
            expectedRevision: sheet.revision,
            scores: parsed,
            feedback,
            reason:reason.trim() || "تصحیح اولیه بر اساس معیارهای سؤال",
          },
        };
        pending.current = cmd;
      }
    } catch (e) {
      M((e as Error).message);
      error.current?.focus();
      return;
    }
    inFlight.current = true;
    B(true);
    M("");
    try {
      const next: S["MarkingSheet"] = await (
        await request(api + "/assess/" + cmd.question, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd.body),
        })
      ).json();
      install(next);
      if(cmd.advance){
        const remaining=next.tasks.filter((t)=>t.question.id!==cmd.question && next.marks.find((m)=>m.questionId===t.question.id)?.score100==null);
        const nextId=remaining[0]?.question.id;
        if(nextId){T(nextId);resetDraft(next,nextId);}else setStage("report");
      }
      pending.current = null;
      D(false);
      R("");
      U(false);
      Q(false);
      M("ارزیابی ذخیره شد.");
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 422) {
        pending.current = null;
        U(false);
      } else U(true);
      M(
        (e as Error).message ||
          "تأیید ثبت دریافت نشد؛ برای ارسال دوبارهٔ همین ارزیابی تلاش دوباره را بزنید.",
      );
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  async function requestReview() {
    if (
      inFlight.current ||
      dirty ||
      !reviewReason.trim() ||
      reason.trim() ||
      releaseReason.trim() ||
      sheet.reviewBlocked
    )
      return;
    inFlight.current = true;
    B(true);
    M("");
    reviewRequest.current ??= {
      requestId: crypto.randomUUID(),
      expectedRevision: sheet.revision,
      reason:reviewReason,
    };
    try {
      await request(api + "/review/" + selected, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewRequest.current),
      });
      const next: S["MarkingSheet"] = await (await request(api)).json();
      install(next);
      reviewRequest.current = null;
      setReviewReason("");
      U(false);
      Q(false);
      M("درخواست بازبینی مستقل ثبت شد.");
    } catch (e) {
      if ((e as Error & { status?: number }).status === 422) {
        reviewRequest.current = null;
        U(false);
      } else U(true);
      M(
        (e as Error).message ||
          "تأیید درخواست دریافت نشد؛ همان درخواست را دوباره ارسال کنید.",
      );
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  async function reload() {
    if (inFlight.current) return;
    inFlight.current = true;
    B(true);
    try {
      const next: S["MarkingSheet"] = await (await request(api)).json();
      install(next);
      pending.current = null;
      publication.current = null;
      reviewRequest.current = null;
      U(false);
      X(false);
      P("");
      setReviewReason("");
      Q(false);
      D(false);
      R("");
      M("وضعیت ثبت‌شده بازخوانی شد.");
    } catch (e) {
      M((e as Error).message || "بازخوانی ممکن نشد؛ پیش‌نویس شما حفظ شد.");
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  async function publish() {
    if (
      inFlight.current ||
      dirty ||
      reason.trim() ||
      pending.current ||
      !confirmed
    )
      return;
    inFlight.current = true;
    B(true);
    publication.current ??= {
      requestId: crypto.randomUUID(),
      expectedRevision: sheet.revision,
      reason: releaseReason.trim() || "صدور کارنامه پس از بررسی نمره‌های ثبت‌شده",
    };
    try {
      const result: S["MarkingReport"] = await (
        await request(api + "/publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(publication.current),
        })
      ).json();
      Z(result);
      V((s) => ({
        ...s,
        publishedVersion: result.version,
        publishedRevision: result.revision,
      }));
      P("");
      Q(false);
      U(false);
      publication.current = null;
      M("نسخهٔ " + result.version.toLocaleString("fa") + " کارنامه منتشر شد.");
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 422) {
        publication.current = null;
        U(false);
      } else U(true);
      M(
        (e as Error).message ||
          "تأیید انتشار دریافت نشد. همان دکمه را برای تلاش دوباره بزنید.",
      );
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  if (lost)
    return (
      <article className="marking-card">
        <h1>دسترسی تصحیح قطع شد</h1>
        <p role="alert">{message}</p>
      </article>
    );
  const hasDraft=dirty||Boolean(reason.trim())||Boolean(releaseReason.trim())||Boolean(reviewReason.trim())||uncertain;
  const locked=busy||uncertain||stale;
  const pendingTasks=sheet.tasks.filter((t)=>sheet.marks.find((m)=>m.questionId===t.question.id)?.score100==null);
  const currentMark=sheet.marks.find((m)=>m.questionId===selected);
  const correction=currentMark?.score100!=null;
  const numberOf=(id:string)=>sheet.preview.rows.findIndex((row)=>row.questionId===id)+1;
  const visibleTasks=sheet.tasks.filter((t)=>!onlyPending||t.question.id===selected||pendingTasks.some((p)=>p.question.id===t.question.id));
  let draftTotal:number|null=null;
  if(task){try{draftTotal=task.rubric.criteria.reduce((sum,c)=>sum+numeric(scores[c.id]??"",c.points100),0)}catch{/* An empty or invalid score is never presented as zero. */}}
  const publishBlock=dirty||reason.trim()?"ابتدا نمرهٔ در حال ویرایش را ذخیره کنید.":sheet.preview.pending>0?`${sheet.preview.pending.toLocaleString("fa")} سؤال هنوز نمره ندارد.`:sheet.reviewBlocked?"ابتدا بازبینی مستقل را تعیین تکلیف کنید.":sheet.publicationBlocked?"ابتدا به اعتراض باز پاسخ دهید.":sheet.publishedVersion>0&&sheet.publishedRevision===sheet.revision&&!publication.current?"کارنامهٔ این نمره‌ها قبلاً صادر شده است.":stale?"اطلاعات تغییر کرده است؛ وضعیت را بازخوانی کنید.":"";
  return <article className="marking-card marking-studio stack">
    <Link href={`/workspace/${encodeURIComponent(center)}/marking`}>بازگشت به پاسخ‌برگ‌ها</Link>
    <div className="exam-flow-heading"><div><h1>{sheet.title}</h1><p>پاسخ‌برگ بی‌نام · کد <bdi>{sheet.id.slice(0,8)}</bdi></p></div><span className="marking-state">{sheet.preview.pending>0?`${sheet.preview.pending.toLocaleString("fa")} سؤال نیازمند نمره`:sheet.publishedVersion&&sheet.publishedRevision===sheet.revision?"کارنامه صادر شده":"آمادهٔ بررسی کارنامه"}</span></div>
    <ExamSteps steps={["ثبت نمره‌ها","بررسی و صدور کارنامه"]} current={stage==="grade"?0:1}/>
    {sheet.canGrade && sheet.tasks.length > 0 && <label className="marking-progress">
      { (sheet.tasks.length - pendingTasks.length).toLocaleString("fa") } از {sheet.tasks.length.toLocaleString("fa")} سؤال تصحیح شده
      <progress value={sheet.tasks.length - pendingTasks.length} max={sheet.tasks.length} />
    </label>}
    <nav className="marking-stage-tabs" aria-label="کار با پاسخ‌برگ">
      {sheet.canGrade&&sheet.tasks.length>0&&<button type="button" className="exam-flow-secondary" aria-pressed={stage==="grade"} disabled={hasDraft||busy} onClick={()=>setStage("grade")}>تصحیح پاسخ‌ها</button>}
      <button type="button" className="exam-flow-secondary" aria-pressed={stage==="report"} disabled={hasDraft||busy} onClick={()=>setStage("report")}>بررسی نمره‌ها و کارنامه</button>
    </nav>
    <p ref={error} tabIndex={-1} role="status">{message}</p>
    {dirty&&<p className="exam-flow-note">نمرهٔ این سؤال ذخیره نشده است.</p>}
    {sheet.reviewBlocked&&<p className="exam-flow-note">بازبینی حل‌نشده وجود دارد؛ ثبت نمره و صدور کارنامه تا تعیین تکلیف متوقف است.</p>}
    {stage==="grade"&&sheet.canGrade&&<>
      <div className="marking-question-bar"><label>سؤال برای تصحیح<select value={selected} disabled={locked||dirty||!!reason.trim()||!!reviewReason.trim()} onChange={(e)=>choose(e.target.value)}>{visibleTasks.map((t)=><option value={t.question.id} key={t.question.id}>سؤال {numberOf(t.question.id).toLocaleString("fa")} · {sheet.marks.find((m)=>m.questionId===t.question.id)?.score100==null?"بدون نمره":points(sheet.marks.find((m)=>m.questionId===t.question.id)?.score100??null)}</option>)}</select></label><label className="marking-confirm"><input type="checkbox" checked={onlyPending} disabled={locked||dirty} onChange={(e)=>setOnlyPending(e.target.checked)}/>فقط سؤال‌های بدون نمره</label><span>{pendingTasks.length.toLocaleString("fa")} سؤال باقی‌مانده</span></div>
      {task&&<section className="marking-work">
        <div className="marking-answer-panel stack"><h2 ref={heading} tabIndex={-1}>سؤال {numberOf(task.question.id).toLocaleString("fa")} و پاسخ هنرجو</h2><QuestionPreview content={task.question} center={center} imageBase={api+"/images/"}/><section className="marking-student-answer"><h3>پاسخ هنرجو</h3><p className="marking-prose">{String(task.answer?.text??"")||"پاسخ متنی ثبت نشده است."}</p>{sheet.files.filter((f)=>f.questionId===selected).map((f)=><p key={f.id}><a href={api+"/files/"+f.id} download>دریافت {f.name}</a></p>)}</section><details className="exam-flow-details"><summary>مشاهدهٔ پاسخ نمونه</summary><p className="marking-prose">{task.rubric.modelResponse||"پاسخ نمونه ثبت نشده است."}</p></details></div>
        <form className="marking-score-panel stack" onSubmit={(e)=>void save(e,true)} aria-label="ثبت نمرهٔ سؤال">
          <fieldset disabled={locked||sheet.reviewBlocked} className="marking-fields"><legend>نمرهٔ سؤال</legend>
            {task.rubric.criteria.map((c)=><div className="marking-criterion" key={c.id}><label htmlFor={"criterion-"+c.id}>{c.title}<span>از {points(c.points100)}</span></label>{c.guide&&<p id={"guide-"+c.id} className="marking-prose">{c.guide}</p>}<div className="marking-score-input"><input id={"criterion-"+c.id} name={c.id} aria-describedby={c.guide?"guide-"+c.id:undefined} inputMode="decimal" required value={scores[c.id]??""} onChange={(e)=>{C({...scores,[c.id]:e.target.value});edit()}}/><button type="button" className="exam-flow-secondary" onClick={()=>{C({...scores,[c.id]:"0"});edit()}}>صفر</button><button type="button" className="exam-flow-secondary" onClick={()=>{C({...scores,[c.id]:String(c.points100/100)});edit()}}>نمرهٔ کامل</button></div></div>)}
            <p className="marking-score-total">{draftTotal===null?"جمع نمره پس از تکمیل همهٔ معیارها نمایش داده می‌شود.":<>جمع ورودی‌ها: <strong>{points(draftTotal)}</strong> از {points(task.question.points100)}</>}</p><p className="marking-input-hint">خانهٔ خالی نمره محسوب نمی‌شود؛ صفر را صریح وارد کنید.</p>
            <details className="exam-flow-details"><summary>{feedback?"بازخورد هنرجو (تکمیل شده)":"افزودن بازخورد برای هنرجو"}</summary><label htmlFor="mark-feedback">بازخورد در کارنامه</label><textarea id="mark-feedback" rows={3} maxLength={5000} value={feedback} onChange={(e)=>{F(e.target.value);edit()}}/></details>
            {correction?<label>دلیل اصلاح نمره (الزامی)<textarea value={reason} rows={2} maxLength={2000} required onChange={(e)=>{R(e.target.value);Q(false);M("")}}/></label>:<details className="exam-flow-details"><summary>دلیل ثبت در سابقه</summary><p>تصحیح اولیه بر اساس معیارهای سؤال</p><label>توضیح تکمیلی (اختیاری)<textarea value={reason} rows={2} maxLength={2000} onChange={(e)=>{R(e.target.value);Q(false)}}/></label></details>}
          </fieldset>
          <div className="exam-flow-actions"><button type="submit" disabled={busy||stale||!!reviewReason.trim()||!!publication.current||!!reviewRequest.current||sheet.reviewBlocked}>{busy?"در حال ثبت…":pending.current?"پیگیری ثبت نمره":"ذخیره و سؤال بعدی"}</button><button type="button" className="exam-flow-secondary" disabled={locked||!!reviewReason.trim()||!!publication.current||!!reviewRequest.current||sheet.reviewBlocked} onClick={()=>void save(null,false)}>فقط ذخیرهٔ نمره</button></div>
          {dirty&&!uncertain&&<button type="button" className="exam-flow-secondary" disabled={busy} onClick={()=>{if(window.confirm("تغییرات نمرهٔ این سؤال کنار گذاشته شود؟")){resetDraft(sheet,selected);M("")}}}>کنارگذاشتن تغییرات این سؤال</button>}
        </form>
      </section>}
      {task&&correction&&<details className="exam-flow-details"><summary>ارجاع سؤال به بازبین مستقل</summary><p>برای بررسی توسط ارزیاب دوم، دلیل درخواست را بنویسید. نمرهٔ اولیه تا پایان بازبینی حفظ می‌شود.</p><label>دلیل بازبینی<textarea value={reviewReason} maxLength={2000} rows={2} disabled={locked} onChange={(e)=>setReviewReason(e.target.value)}/></label><button type="button" disabled={busy||dirty||stale||sheet.reviewBlocked||!!pending.current||!!publication.current||(uncertain&&!reviewRequest.current)||!reviewReason.trim()||!!reason.trim()||!!releaseReason.trim()} onClick={requestReview}>{reviewRequest.current?"پیگیری درخواست بازبینی":"ارسال به بازبین مستقل"}</button>{reviewReason&&!uncertain&&<button type="button" className="exam-flow-secondary" onClick={()=>setReviewReason("")}>انصراف از درخواست</button>}</details>}
    </>}
    {stage==="report"&&<section className="marking-report-stage stack">
      <div className="exam-flow-heading"><div><h2 ref={reportHeading} tabIndex={-1}>بررسی نمره‌ها</h2><p>{sheet.publishedVersion>0?"آخرین کارنامه: نسخهٔ "+sheet.publishedVersion.toLocaleString("fa"):"هنوز کارنامه‌ای صادر نشده است."}</p></div><div data-no-print><PrintButton key={sheet.revision} label="چاپ نمره‌های ذخیره‌شده" disabled={dirty||busy||uncertain||stale}/></div></div>
      {sheet.publishedVersion>0&&sheet.publishedRevision!==sheet.revision&&<p className="exam-flow-note">نمره‌ها تغییر کرده‌اند؛ دانش‌آموز تا صدور نسخهٔ جدید، کارنامهٔ قبلی را می‌بیند.</p>}
      <ReportTable value={sheet.preview}/>
      {sheet.canPublish?<section className="marking-release stack"><h2>{sheet.publishedVersion?"صدور نسخهٔ جدید کارنامه":"صدور کارنامه برای دانش‌آموز"}</h2>
        {publishBlock?<p role="status" className="exam-flow-note">{publishBlock}</p>:<p>نمره‌های ثبت‌شده را بررسی کنید. با تأیید شما، این نسخه برای دانش‌آموز قابل مشاهده می‌شود؛ زمان مجاز انتشار در سرور بررسی می‌شود.</p>}
        {sheet.preview.pending>0&&sheet.canGrade&&sheet.tasks.length>0&&<button type="button" className="exam-flow-secondary" disabled={hasDraft||busy} onClick={()=>{const id=pendingTasks[0]?.question.id;if(id)choose(id);setStage("grade")}}>ادامهٔ تصحیح سؤال‌های باقی‌مانده</button>}
        <details className="exam-flow-details"><summary>زمان انتشار و توضیح سابقه</summary><p>زمان مجاز: {sheet.resultMode==="manual"?"با تأیید دبیر":sheet.resultMode==="scheduled"?"زمان تعیین‌شده در آزمون":"پس از پایان همهٔ مهلت‌ها"}</p>{sheet.publicationHeld&&<p>نتیجه بر اساس کلید نسخهٔ {sheet.keyVersion.toLocaleString("fa")} بازتصحیح شده است و به تأیید انتشار جدید نیاز دارد.</p>}<label>توضیح صدور (اختیاری)<input maxLength={2000} placeholder="صدور کارنامه پس از بررسی نمره‌های ثبت‌شده" value={releaseReason} disabled={locked||!!publication.current} onChange={(e)=>{P(e.target.value);Q(false)}}/></label></details>
        <label className="marking-confirm"><input type="checkbox" checked={confirmed} disabled={busy||uncertain||!!publishBlock||!!pending.current||!!reviewRequest.current} onChange={(e)=>Q(e.target.checked)}/>نمره‌ها را بررسی کردم و نمایش این کارنامه به دانش‌آموز را تأیید می‌کنم.</label>
        <button type="button" disabled={busy||!!publishBlock||!confirmed||!!pending.current||!!reviewRequest.current||(uncertain&&!publication.current)} onClick={publish}>{busy?"در حال صدور…":publication.current?"پیگیری صدور کارنامه":"تأیید و صدور کارنامه"}</button>
      </section>:<p className="exam-flow-note">صدور کارنامه به کاربر دارای مجوز انتشار نتیجه سپرده می‌شود.</p>}
      {published&&<p className="exam-flow-note" role="status">کارنامهٔ نسخهٔ {published.version.toLocaleString("fa")} صادر شد؛ نمرهٔ کل {points(published.score100)}.</p>}
    </section>}
    {sheet.reviews.length>0&&<details className="exam-flow-details" open={sheet.reviewBlocked}><summary>وضعیت بازبینی‌ها</summary>{sheet.reviews.map((r)=><p key={r.id}>{({requested:"در انتظار ارزیاب دوم",conflict:"در انتظار حل اختلاف",confirmed:"نمرهٔ اولیه تأیید شد",resolved:"اختلاف حل شد"} as Record<string,string>)[r.state]} {reviewPermission&&<Link href={`/workspace/${encodeURIComponent(center)}/reviewing/review/${r.id}`}>مشاهدهٔ بازبینی</Link>}</p>)}</details>}
    <details className="exam-flow-details" open={stale||uncertain?true:undefined}><summary>بازخوانی و رفع مشکل ثبت</summary><p>نسخهٔ ارزیابی: {sheet.revision.toLocaleString("fa")}. بازخوانی، تغییرات تأییدنشدهٔ این پنجره را کنار می‌گذارد.</p>{hasDraft&&<label className="marking-confirm"><input type="checkbox" checked={discard} onChange={(e)=>G(e.target.checked)}/>از تغییرات تأییدنشدهٔ این پنجره صرف‌نظر می‌کنم.</label>}<button type="button" className="exam-flow-secondary" disabled={busy||(hasDraft&&!discard)} onClick={reload}>دریافت وضعیت ذخیره‌شده</button></details>
  </article>;
}
