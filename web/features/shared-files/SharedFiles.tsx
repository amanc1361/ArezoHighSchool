"use client";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, json } from "../notifications/types";
import "./shared-files.css";

type ClassOption = { id: string; label: string };
type Item = {
  id: string; title: string; description: string; fileName: string;
  mime: string; size: number; createdAt: string; ownerName: string;
  mine: boolean; classes: ClassOption[];
};
type Data = { canUpload: boolean; canManage: boolean; role: string; classes: ClassOption[]; items: Item[] };

const fa = (v: string | number) => String(v).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
const sizeLabel = (n: number) =>
  n >= 1024 * 1024 ? fa((n / 1024 / 1024).toFixed(1)) + " مگابایت" : fa(Math.max(1, Math.round(n / 1024))) + " کیلوبایت";
const kindLabel = (mime: string) =>
  mime === "application/pdf" ? "PDF" : mime.startsWith("image/") ? "عکس"
  : mime.includes("word") || mime === "application/msword" ? "Word"
  : mime.includes("sheet") || mime.includes("excel") ? "Excel" : "PowerPoint";
const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(new Date(iso));

export function SharedFiles({ center }: { center: string }) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/shared-files";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [preview, setPreview] = useState<Item | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [classIds, setClassIds] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);

  async function load(signal?: AbortSignal) {
    setData(await api<Data>(root, { signal }));
  }
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  const items = useMemo(() => {
    const q = query.trim();
    return (data?.items ?? []).filter(
      (i) => !q || i.title.includes(q) || i.description.includes(q) || i.fileName.includes(q),
    );
  }, [data, query]);

  function openNew() {
    setEditing(null); setTitle(""); setDescription(""); setClassIds([]); setFile(null);
    setShowForm(true); setError(""); setStatus("");
  }
  function openEdit(item: Item) {
    setEditing(item); setTitle(item.title); setDescription(item.description);
    setClassIds(item.classes.map((c) => c.id)); setFile(null);
    setShowForm(true); setError(""); setStatus("");
  }
  const toggleClass = (id: string) =>
    setClassIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(""); setStatus("");
    if (!title.trim()) return setError("عنوان فایل را وارد کنید.");
    if (classIds.length === 0) return setError("دست‌کم یک کلاس برای اشتراک انتخاب کنید.");
    if (!editing) {
      if (!file) return setError("فایل را انتخاب کنید.");
      if (file.size > 20 * 1024 * 1024) return setError("حجم فایل بیشتر از ۲۰ مگابایت است.");
    }
    setBusy(true);
    try {
      if (editing) {
        await api(root + "/" + editing.id, json("PUT", { title, description, classIds }));
        setStatus("تغییرات فایل ذخیره شد.");
      } else {
        const body = new FormData();
        body.set("title", title);
        body.set("description", description);
        classIds.forEach((id) => body.append("classIds", id));
        body.set("file", file as File);
        await api(root, { method: "POST", body });
        setStatus("فایل بارگذاری و برای کلاس‌های انتخاب‌شده به اشتراک گذاشته شد.");
      }
      setShowForm(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: Item) {
    if (!confirm("فایل «" + item.title + "» حذف شود؟ دانش‌آموزان دیگر آن را نمی‌بینند.")) return;
    setBusy(true); setError("");
    try {
      await api(root + "/" + item.id, { method: "DELETE" });
      setStatus("فایل حذف شد.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return <p className="sf-loading">در حال دریافت فایل‌ها…</p>;
  const canUpload = data?.canUpload ?? false;

  return (
    <section className="shared-files">
      <div className="sf-heading">
        <div>
          <h1>فایل‌های آموزشی</h1>
          <p>{canUpload
            ? "فایل را بارگذاری کنید و برای یک یا چند کلاس به اشتراک بگذارید؛ دانش‌آموزان همان کلاس‌ها آن را دانلود می‌کنند."
            : "فایل‌هایی که برای کلاس شما به اشتراک گذاشته شده‌اند؛ برای دیدن یا دانلود روی هر فایل بزنید."}</p>
        </div>
        {canUpload && !showForm && (
          <button type="button" className="sf-primary" onClick={openNew}>＋ بارگذاری فایل</button>
        )}
      </div>

      {error && <p className="sf-alert" role="alert">{error}</p>}
      {status && <p className="sf-status" role="status">{status}</p>}

      {showForm && canUpload && (
        <form className="sf-form" onSubmit={submit}>
          <h2>{editing ? "ویرایش فایل" : "بارگذاری فایل تازه"}</h2>
          <div className="sf-grid">
            <label>عنوان فایل
              <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200}
                placeholder="مثلاً جزوهٔ فصل سوم ریاضی" />
            </label>
            {!editing && (
              <label>فایل (PDF، عکس، Word، Excel، PowerPoint ـ حداکثر ۲۰ مگابایت)
                <input type="file" required
                  accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
            )}
            <label className="sf-wide">توضیح (اختیاری)
              <textarea value={description} onChange={(e) => setDescription(e.target.value)}
                maxLength={2000} rows={2} placeholder="توضیح کوتاه برای دانش‌آموزان" />
            </label>
          </div>
          <fieldset className="sf-classes">
            <legend>اشتراک برای کلاس‌ها</legend>
            {(data?.classes ?? []).length === 0 && <p>کلاس فعالی پیدا نشد.</p>}
            <div className="sf-class-grid">
              {(data?.classes ?? []).map((c) => (
                <label key={c.id} className={classIds.includes(c.id) ? "sf-chip sf-chip-on" : "sf-chip"}>
                  <input type="checkbox" checked={classIds.includes(c.id)} onChange={() => toggleClass(c.id)} />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="sf-form-actions">
            <button type="submit" className="sf-primary" disabled={busy}>
              {busy ? "در حال انجام…" : editing ? "ذخیرهٔ تغییرات" : "بارگذاری و اشتراک"}
            </button>
            <button type="button" className="sf-secondary" disabled={busy} onClick={() => setShowForm(false)}>انصراف</button>
          </div>
        </form>
      )}

      <label className="sf-search">جست‌وجو در فایل‌ها
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="عنوان یا توضیح فایل" />
      </label>

      {items.length === 0 ? (
        <div className="sf-empty">
          <strong>هنوز فایلی نیست</strong>
          <p>{canUpload ? "با دکمهٔ «بارگذاری فایل» اولین فایل را برای کلاس‌ها به اشتراک بگذارید."
            : "هر وقت دبیر فایلی برای کلاس شما بگذارد، اینجا دیده می‌شود."}</p>
        </div>
      ) : (
        <ul className="sf-list">
          {items.map((item) => {
            const previewable = item.mime === "application/pdf" || item.mime.startsWith("image/");
            const manageable = item.mine || (data?.canManage ?? false);
            return (
              <li key={item.id} className="sf-row">
                <span className="sf-kind" aria-hidden="true">{kindLabel(item.mime)}</span>
                <div className="sf-main">
                  <strong>{item.title}</strong>
                  {item.description && <span>{item.description}</span>}
                  <small>
                    {item.fileName} · {sizeLabel(item.size)} · {item.ownerName} · {dateLabel(item.createdAt)}
                  </small>
                  <span className="sf-tags">
                    {item.classes.map((c) => <em key={c.id}>{c.label}</em>)}
                  </span>
                </div>
                <div className="sf-actions">
                  {previewable && (
                    <button type="button" className="sf-secondary" onClick={() => setPreview(item)}>پیش‌نمایش</button>
                  )}
                  <a className="sf-primary" href={root + "/" + item.id + "/download"}>دانلود</a>
                  {manageable && (
                    <>
                      <button type="button" className="sf-secondary" disabled={busy} onClick={() => openEdit(item)}>ویرایش</button>
                      <button type="button" className="sf-danger" disabled={busy} onClick={() => remove(item)}>حذف</button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {preview && (
        <div className="sf-modal" role="dialog" aria-modal="true" aria-label={"پیش‌نمایش " + preview.title}>
          <div className="sf-modal-card">
            <div className="sf-modal-head">
              <strong>{preview.title}</strong>
              <div className="sf-actions">
                <a className="sf-primary" href={root + "/" + preview.id + "/download"}>دانلود</a>
                <button type="button" className="sf-secondary" onClick={() => setPreview(null)}>بستن</button>
              </div>
            </div>
            {preview.mime.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={root + "/" + preview.id + "/preview"} alt={preview.title} />
            ) : (
              <iframe src={root + "/" + preview.id + "/preview"} title={preview.title} />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
