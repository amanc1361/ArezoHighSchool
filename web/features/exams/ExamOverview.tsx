"use client";

import { useEffect, useState } from "react";
import type { components } from "../identity/schema";

type Schema = components["schemas"];

function useOverviewData<T>(url: string) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ url: string; data?: T }>();
  const [failed, setFailed] = useState("");
  useEffect(() => {
    if (result?.url === url) return;
    const controller = new AbortController();
    setFailed("");
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data: T = await response.json();
        if (!controller.signal.aborted) {
          setFailed("");
          setResult({ url, data });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(url);
      });
    return () => controller.abort();
  }, [url, attempt, result?.url]);
  return {
    data: result?.data,
    current: result?.url === url,
    status: failed !== url ? <p role="status">در حال دریافت…</p> :
      <p role="alert">دریافت اطلاعات ممکن نشد. <button type="button" onClick={() => {
        setFailed("");
        retry((n) => n + 1);
      }}>تلاش دوباره</button></p>,
  };
}

function Schedule({ url }: { url: string }) {
  const { data, status, current } = useOverviewData<Schema["ExamPreview"]>(url);
  if (!current || !data) return status;
  const format = (date: string) => date ? new Date(date).toLocaleString("fa-IR", {
    timeZone: data.timezone, dateStyle: "medium", timeStyle: "short",
  }) : "تعیین نشده";
  const subjects = [...new Set(data.questions.map((q) => q.subject).filter(Boolean))];
  return <dl>
    <div><dt>آغاز دسترسی</dt><dd>{format(data.opensAt)}</dd></div>
    <div><dt>پایان دسترسی</dt><dd>{format(data.closesAt)}</dd></div>
    <div><dt>داوطلبان مجاز</dt><dd>{data.audience.toLocaleString("fa")} نفر</dd></div>
    <div><dt>بارم کل</dt><dd>{(data.points100 / 100).toLocaleString("fa")}</dd></div>
    {!!subjects.length && <div><dt>درس‌های سؤال‌ها</dt><dd>{subjects.join("، ")}</dd></div>}
    {!!data.content.classes?.length && <div><dt>کلاس‌های انتخاب‌شده</dt><dd>{data.content.classes.length.toLocaleString("fa")}</dd></div>}
  </dl>;
}

function QueueSummary({ url }: { url: string }) {
  const [page, setPage] = useState(1);
  const { data, status, current } = useOverviewData<Schema["MarkingQueue"]>(url + "&page=" + page);
  if (!data) return status;
  const { items, total, pageSize } = data;
  const pages = Math.ceil(total / pageSize);
  return <section aria-label="وضعیت پاسخ‌برگ‌ها">
    <strong>کل پاسخ‌برگ‌های تحویل‌شده در دسترس شما · {total.toLocaleString("fa")}</strong>
    {pages > 1 && <div className="exam-overview-pages">
      <button type="button" disabled={data.page === 1} onClick={() => setPage(data.page - 1)}>قبلی</button>
      <span role="status">آمار صفحهٔ {data.page.toLocaleString("fa")} از {pages.toLocaleString("fa")} · {items.length.toLocaleString("fa")} پاسخ‌برگ</span>
      <button type="button" disabled={data.page >= pages} onClick={() => setPage(data.page + 1)}>بعدی</button>
    </div>}
    {!current && <div>
      {status}
      <button type="button" onClick={() => setPage(data.page)}>بازگشت به صفحهٔ {data.page.toLocaleString("fa")}</button>
    </div>}
    {current && !!items.length && <dl>
      <div><dt>شروع‌نشده</dt><dd>{items.filter((v) => v.pending < 0).length.toLocaleString("fa")}</dd></div>
      <div><dt>در انتظار ارزیابی</dt><dd>{items.filter((v) => v.pending > 0).length.toLocaleString("fa")}</dd></div>
      <div><dt>ارزیابی کامل</dt><dd>{items.filter((v) => v.pending === 0).length.toLocaleString("fa")}</dd></div>
      <div><dt>کارنامهٔ منتشرشده</dt><dd>{items.filter((v) => v.publishedVersion > 0).length.toLocaleString("fa")}</dd></div>
    </dl>}
  </section>;
}

export function ExamOverview({ center, id, marking }: { center: string; id: string; marking: boolean }) {
  const [open, setOpen] = useState(false);
  const api = "/api/centers/" + encodeURIComponent(center);
  return <details className="exam-overview" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>{marking ? "زمان، مخاطبان و وضعیت تصحیح" : "زمان، مخاطبان و بارم"}</summary>
    {open && <>
      <Schedule url={api + "/exams/" + encodeURIComponent(id)} />
      {marking && <QueueSummary url={api + "/marking?exam=" + encodeURIComponent(id)} />}
    </>}
  </details>;
}
