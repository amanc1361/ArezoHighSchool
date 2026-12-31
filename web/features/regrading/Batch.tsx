"use client";
import { ExamSteps } from "../exam-flow/Steps";
import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { components } from "../identity/schema";
import { points } from "../marking/Report";
import { regradeRequest } from "./Editor";
type S = components["schemas"];
export function RegradeBatch({ center, initial, canOpenMarking }: { center: string; initial: S["RegradeBatch"]; canOpenMarking: boolean }) {
  const [batch, setBatch] = useState(initial), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [stale, setStale] = useState(false), [lost, setLost] = useState(false);
  const feedback = useRef<HTMLParagraphElement>(null), root = `/workspace/${encodeURIComponent(center)}`;
  const [page, setPage] = useState(1), size = 50;
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!confirmed || busy || stale || !batch.canApply || batch.appliedAt) return;
    setBusy(true); setMessage("");
    try {
      setBatch(await regradeRequest<S["RegradeBatch"]>(`/api/centers/${encodeURIComponent(center)}/regrading/batches/${batch.id}/apply`, { confirmed: true }));
      setMessage("بازتصحیح ثبت شد. کارنامه‌های قبلی حفظ شده‌اند؛ نتیجهٔ جدید برای انتشار صریح آماده می‌شود.");
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if ([409, 410, 422].includes(status || 0)) setStale(true);
      if ([401, 403, 404].includes(status || 0)) setLost(true);
      setMessage(status ? (e as Error).message : "تأیید ثبت دریافت نشد. همان عملیات را دوباره ارسال کنید؛ تکرار آن نسخهٔ دیگری نمی‌سازد.");
    } finally { setBusy(false); requestAnimationFrame(() => feedback.current?.focus()); }
  }
  if (lost) return <p role="alert">دسترسی به این پیش‌نمایش قطع شده است. برای بررسی دسترسی، دوباره وارد مرکز شوید.</p>;
  return <div className="stack">
    <ExamSteps steps={["اصلاح کلید سؤال","بررسی اثر بر نمره‌ها","تأیید بازتصحیح"]} current={batch.appliedAt?2:1}/>
    <section className="regrade-notice" aria-label="خلاصهٔ اثر بازتصحیح">
      <p>نسخهٔ مبنا: {batch.baseVersion.toLocaleString("fa")} · {batch.total.toLocaleString("fa")} پاسخ‌برگ · {batch.changed.toLocaleString("fa")} پاسخ‌برگ با تغییر نمره</p>
      <p>محدودهٔ اصلاح: {batch.changes.length.toLocaleString("fa")} کلید سؤال</p>
      <p>دلیل ثبت‌شده: {batch.reason}</p>
      <p>{batch.appliedAt ? "بازتصحیح ثبت‌شده · نسخهٔ کلید " + batch.targetVersion?.toLocaleString("fa") : "اعتبار پیش‌نمایش تا " + new Date(batch.expiresAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" , year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</p>
      <p>پاسخ‌برگ‌های در حال پاسخ‌دادن ({batch.unsubmitted.toLocaleString("fa")} مورد) در این دسته نیستند؛ پس از تحویل با کلید جاری تصحیح می‌شوند. نمرهٔ نامشخص به معنی صفر نیست.</p>
      {batch.blocked > 0 && <p role="alert">{batch.blocked.toLocaleString("fa")} پاسخ‌برگ بازبینی یا اعتراض باز دارند. ابتدا آن موارد را ببندید و پیش‌نمایش تازه بسازید.</p>}
      {!batch.canApply && !batch.appliedAt && batch.blocked === 0 && <p role="status">مهلت این پیش‌نمایش پایان یافته است. برای ادامه، «ساخت پیش‌نمایش تازه» را انتخاب کنید؛ این دسته قابل اعمال نیست.</p>}
    </section>
    <div className="marking-table-scroll" role="region" aria-label="مقایسهٔ نمره‌ها" tabIndex={0}>
      <table><caption className="visually-hidden">اثر اصلاح کلید بر پاسخ‌برگ‌های بی‌نام</caption><thead><tr><th scope="col">پاسخ‌برگ</th><th scope="col">پیش از تغییر</th><th scope="col">پس از تغییر</th><th scope="col">تفاوت</th><th scope="col">ارزیابی نامشخص</th><th scope="col">وضعیت</th></tr></thead>
        <tbody>{batch.rows.slice((page - 1) * size, page * size).map((row, i) => <tr key={row.sheetId}><th scope="row" data-label="پاسخ‌برگ">{canOpenMarking ? <Link href={`${root}/marking/${row.sheetId}`}>پاسخ‌برگ {((page - 1) * size + i + 1).toLocaleString("fa")}</Link> : "پاسخ‌برگ " + ((page - 1) * size + i + 1).toLocaleString("fa")}</th><td data-label="پیش از تغییر">{points(row.before100)}</td><td data-label="پس از تغییر">{points(row.after100)}</td><td data-label="تفاوت">{points(row.delta100)}</td><td data-label="ارزیابی نامشخص">{row.pending.toLocaleString("fa")}</td><td data-label="وضعیت">{row.blocked ? "در انتظار پایان بازبینی" : "آماده"}{row.publishedVersion > 0 ? " · دارای کارنامهٔ منتشرشده" : ""}</td></tr>)}</tbody>
      </table>
    </div>
    <p className="marking-table-hint">جدول را برای مشاهدهٔ همهٔ ستون‌ها به‌صورت افقی پیمایش کنید.</p>
    {batch.rows.length > size && <nav className="regrade-actions" aria-label="صفحه‌بندی اثر بازتصحیح">
      <button type="button" disabled={page === 1} onClick={() => setPage((n) => n - 1)}>صفحهٔ قبلی</button>
      <p role="status">صفحهٔ {page.toLocaleString("fa")} از {Math.ceil(batch.rows.length / size).toLocaleString("fa")}؛ تأیید برای تمام {batch.total.toLocaleString("fa")} پاسخ‌برگ است.</p>
      <button type="button" disabled={page * size >= batch.rows.length} onClick={() => setPage((n) => n + 1)}>صفحهٔ بعدی</button>
    </nav>}
    {!batch.appliedAt && <form className="stack" aria-label="تأیید بازتصحیح گروهی" onSubmit={apply}>
      <label className="regrade-check"><input type="checkbox" name="confirmed" required checked={confirmed} disabled={busy || stale || !batch.canApply} onChange={(e) => setConfirmed(e.target.checked)} /><span>اثر این دسته را بررسی کردم و بازتصحیح را تأیید می‌کنم. کارنامهٔ منتشرشده بدون انتشار صریح نسخهٔ تازه تغییر نمی‌کند.</span></label>
      <button type="submit" disabled={busy || stale || !batch.canApply}>{busy ? "در حال ثبت بازتصحیح…" : "اعمال بازتصحیح گروهی"}</button>
    </form>}
    <p ref={feedback} role="status" tabIndex={-1}>{message}</p>
    {batch.appliedAt&&canOpenMarking&&<Link className="button" href={`${root}/marking?exam=${encodeURIComponent(batch.examId)}`}>بررسی نمره‌ها و صدور کارنامهٔ جدید</Link>}
    {batch.appliedAt && <p role="status">نسخهٔ جدید کلید ثبت شده است. نمره‌های دستی و کارنامه‌های قبلی حفظ شدند. انتشار نتیجهٔ تازه از بخش تصحیح و کارنامه انجام می‌شود.</p>}
    <Link href={`${root}/regrading/${batch.examId}`}>{stale || !batch.canApply && !batch.appliedAt ? "ساخت پیش‌نمایش تازه" : "بازگشت به کلید آزمون"}</Link>
  </div>;
}
