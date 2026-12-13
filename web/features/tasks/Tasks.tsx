"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { persian, monthGrid, persianMonths } from "../../lib/persian-date";
import { api, json, date } from "../notifications/types";
import type { components } from "../identity/schema";
import { NavIcon } from "../workspace/NavIcon";
import styles from "./tasks.module.css";

const states = { todo: "در انتظار", doing: "در حال انجام", done: "انجام‌شده" };
type Task = components["schemas"]["CenterTask"];
type Workspace = components["schemas"]["TaskWorkspace"];
const count = (n: number) => n.toLocaleString("fa-IR");
const dayText = (value: string) =>
  persian(value).replace(/[0-9]/g, (d) => count(Number(d)));

function TaskCalendar({
  items,
  today,
  open,
}: {
  items: Task[];
  today: string;
  open: (id: string) => void;
}) {
  const [year, month] = persian(today).split("/").map(Number);
  const [offset, setOffset] = useState(0);
  const index = year * 12 + month - 1 + offset;
  const currentYear = Math.floor(index / 12),
    currentMonth = (index % 12) + 1;
  const days = monthGrid(currentYear, currentMonth);
  return (
    <section className={styles.calendar}>
      <div className={styles.month}>
        <button
          onClick={() => setOffset(offset - 1)}
          disabled={index <= 1300 * 12}
        >
          ماه قبل
        </button>
        <strong aria-live="polite">
          {persianMonths[currentMonth - 1]}{" "}
          {currentYear.toLocaleString("fa-IR", { useGrouping: false })}
        </strong>
        <button
          onClick={() => setOffset(offset + 1)}
          disabled={index >= 1600 * 12 + 11}
        >
          ماه بعد
        </button>
      </div>
      <div className={styles.grid}>
        {["ش", "ی", "د", "س", "چ", "پ", "ج"].map((d) => (
          <strong key={d}>{d}</strong>
        ))}
        {days.map((day) => {
          const matches = items.filter((t) => t.due === day.date);
          return (
            <div
              key={day.date}
              data-current={day.date === today}
              data-empty={!day.inMonth || !matches.length}
              className={styles.day}
            >
              {day.inMonth && (
                <>
                  <time dateTime={day.date}>
                    {count(day.day)}
                    <span> {persianMonths[currentMonth - 1]}</span>
                  </time>
                  {matches.map((t) => (
                    <button key={t.id} onClick={() => open(t.id)}>
                      {t.title}
                    </button>
                  ))}
                </>
              )}
            </div>
          );
        })}
      </div>
      {!days.some((d) => d.inMonth && items.some((t) => t.due === d.date)) && (
        <p>در این ماه کاری با این فیلترها ندارید.</p>
      )}
    </section>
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

export function Tasks({ center }: { center: string }) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/tasks";
  const [data, setData] = useState<Workspace | null>(null);
  const [view, setView] = useState("list");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const selected = useSearchParams().get("task");
  const task = data?.items.find((t) => t.id === selected);
  const pending = useRef<{ body: string; requestId: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<Workspace>(root, { signal: controller.signal })
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [root]);
  useEffect(() => {
    setEditing(false);
    setError("");
    setDirty(false);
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
  async function submit(
    event: FormEvent<HTMLFormElement>,
    action: string,
    target = task,
  ) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const payload: Record<string, unknown> = {
        action,
        id: target?.id || "",
        revision: target?.revision || 0,
      };
      for (const [key, value] of fields) {
        if (typeof value === "string") payload[key] = value;
        else if (value.size) {
          payload.filename = value.name;
          payload.attachment = await encodeFile(value);
        }
      }
      if (action === "save") {
        if (!due) throw Error("موعد کار را به تاریخ شمسی وارد کنید.");
        payload.due = due;
      }
      if (
        action === "note" &&
        !String(payload.comment || "").trim() &&
        !payload.attachment
      )
        throw Error("یک یادداشت بنویسید یا فایل انتخاب کنید.");
      const body = JSON.stringify(payload);
      if (pending.current?.body !== body)
        pending.current = { body, requestId: crypto.randomUUID() };
      const result = await api<{ id: string }>(
        root,
        json("POST", { ...payload, requestId: pending.current.requestId }),
      );
      const next = await api<Workspace>(root);
      setData(next);
      pending.current = null;
      if (action !== "move") setDirty(false);
      setEditing(false);
      if (action === "note") form.reset();
      if (action === "save" && result.id !== selected) {
        const url = new URL(location.href);
        url.searchParams.set("task", result.id);
        window.history.replaceState(null, "", url);
      }
      setStatus(action === "note" ? "یادداشت ثبت شد." : "تغییرات ذخیره شد.");
      if (target && !selected) {
        requestAnimationFrame(() =>
          document.getElementById("task-" + target.id)?.focus(),
        );
      } else heading.current?.focus();
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "پاسخ دریافت نشد. برای پیگیری، دوباره ذخیره کنید."
          : (e as Error).message,
      );
      requestAnimationFrame(() =>
        document.getElementById("task-error")?.focus(),
      );
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <div role="status">
        {error || "در حال دریافت کارها…"}{" "}
        {error && (
          <button onClick={() => location.reload()}>تلاش دوباره</button>
        )}
      </div>
    );
  const late = (t: Task) => t.status !== "done" && t.due < data.today;
  const visible = data.items.filter(
    (t) =>
      (filter === "all" ||
        (filter === "late"
          ? late(t)
          : filter === "blocked"
            ? t.blocked
            : t.status === filter)) &&
      [t.title, t.ownerName, t.helperName].some((value) =>
        value.includes(query.trim()),
      ),
  );
  const create = selected === "new" && data.manager;
  const editor = create || (task && editing);
  const title = create
    ? "کار جدید"
    : task?.title || (data.manager ? "مدیریت کارها" : "کارهای من");
  function row(t: Task) {
    return (
      <button
        key={t.id}
        id={"task-" + t.id}
        disabled={busy}
        className={styles.row}
        onClick={() => open(t.id)}
      >
        <span>
          <strong>{t.title}</strong>
          <small>
            {t.ownerName}
            {t.children > 0 &&
              " · " +
                count(t.completed) +
                " از " +
                count(t.children) +
                " زیرکار"}
          </small>
        </span>
        <time dateTime={t.due} data-late={late(t)}>
          {late(t) ? "معوق · " : ""}
          {t.due === data?.today ? "امروز" : dayText(t.due)}
        </time>
        {(view !== "board" || t.blocked) && (
          <span className={styles.state} data-status={t.status}>
            {t.blocked ? "منتظر پیش‌نیاز" : states[t.status]}
          </span>
        )}
        <NavIcon name="chevron" />
      </button>
    );
  }
  return (
    <section className={styles.tasks}>
      {selected && (
        <button
          disabled={busy}
          className={styles.back}
          onClick={() => open("")}
        >
          → همهٔ کارها
        </button>
      )}
      <div className={styles.heading}>
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {!selected && data.manager && (
          <button
            onClick={() => {
              setDue(data.today);
              open("new");
            }}
          >
            افزودن کار
          </button>
        )}
        {task && data.manager && !editing && (
          <button
            disabled={busy}
            onClick={() => {
              if (dirty && !confirm("یادداشت ذخیره‌نشده کنار گذاشته شود؟"))
                return;
              setDirty(false);
              setDue(task.due);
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
            onClick={() => {
              if (
                !dirty ||
                confirm("با بازخوانی، تغییرات فرم کنار گذاشته شوند؟")
              )
                location.reload();
            }}
          >
            بازخوانی
          </button>
        </div>
      )}
      {status && <p role="status">{status}</p>}
      {!selected ? (
        <>
          <nav className={styles.views} aria-label="نمای کارها">
            {Object.entries({
              list: "فهرست",
              board: "تابلو",
              calendar: "تقویم",
            }).map(([key, label]) => (
              <button
                key={key}
                aria-pressed={view === key}
                onClick={() => setView(key)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className={styles.tools}>
            <input
              type="search"
              aria-label="جست‌وجوی کار"
              placeholder="نام کار، مسئول یا همکار"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="فیلتر کارها"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {Object.entries({
                all: "همهٔ کارها",
                late: "معوق",
                blocked: "منتظر پیش‌نیاز",
                ...states,
              }).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {!visible.length ? (
            <div className={styles.empty}>
              <h2>
                {data.items.length ? "کاری پیدا نشد" : "هنوز کاری ثبت نشده است"}
              </h2>
              {data.items.length > 0 ? (
                <button
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  پاک کردن فیلترها
                </button>
              ) : (
                <p>
                  {data.manager
                    ? "برای شروع، «افزودن کار» را انتخاب کنید."
                    : "کارهای واگذارشده به شما اینجا نمایش داده می‌شوند."}
                </p>
              )}
            </div>
          ) : view === "calendar" ? (
            <TaskCalendar items={visible} today={data.today} open={open} />
          ) : view === "board" ? (
            <div className={styles.board}>
              {Object.entries(states).map(([key, label]) => {
                const column = visible.filter((t) => t.status === key);
                return (
                  <section key={key}>
                    <h2>
                      {label} · {count(column.length)}
                    </h2>
                    {column.map((item) => {
                      const next =
                        item.status === "todo"
                          ? "doing"
                          : item.status === "doing"
                            ? "done"
                            : "todo";
                      const label = {
                        doing: "شروع کار",
                        done: "اتمام کار",
                        todo: "بازگشایی",
                      }[next];
                      return (
                        <div key={item.id} className={styles.boardItem}>
                          {row(item)}
                          {!item.blocked && (
                            <form
                              onSubmit={(event) => submit(event, "move", item)}
                            >
                              <input type="hidden" name="status" value={next} />
                              <button
                                disabled={
                                  busy ||
                                  (next === "done" &&
                                    item.completed < item.children)
                                }
                                aria-label={label + "، " + item.title}
                              >
                                {label}
                              </button>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </section>
                );
              })}
            </div>
          ) : (
            <div className={styles.list}>{visible.map(row)}</div>
          )}
        </>
      ) : editor ? (
        <form
          key={selected}
          className={styles.panel}
          onSubmit={(e) => submit(e, "save")}
          onChange={() => setDirty(true)}
        >
          <fieldset disabled={busy}>
            <label>
              عنوان کار
              <input
                name="title"
                required
                maxLength={160}
                defaultValue={task?.title}
              />
            </label>
            <div className={styles.pair}>
              <label>
                مسئول
                <select name="owner" required defaultValue={task?.owner || ""}>
                  <option value="">انتخاب مسئول</option>
                  {data.people.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
              <PersianDateField
                label="موعد انجام"
                value={due}
                onChange={(value) => {
                  setDue(value);
                  setDirty(true);
                }}
              />
            </div>
            <label>
              توضیحات
              <textarea
                name="description"
                rows={3}
                maxLength={4000}
                defaultValue={task?.description}
              />
            </label>
            <details
              open={Boolean(task?.parent || task?.helper || task?.prerequisite)}
            >
              <summary>همکار، کار اصلی و پیش‌نیاز</summary>
              <label>
                همکار
                <select name="helper" defaultValue={task?.helper || ""}>
                  <option value="">بدون همکار</option>
                  {data.people.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.pair}>
                {(
                  [
                    ["parent", "کار اصلی"],
                    ["prerequisite", "پیش‌نیاز"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <select name={key} defaultValue={task?.[key] || ""}>
                      <option value="">بدون {label}</option>
                      {data.items
                        .filter((t) => t.id !== selected)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
            <div className={styles.actions}>
              <button>ذخیرهٔ کار</button>
              {editing && (
                <button
                  type="button"
                  className={styles.back}
                  onClick={() => {
                    setEditing(false);
                    setDirty(false);
                    setError("");
                  }}
                >
                  انصراف
                </button>
              )}
            </div>
          </fieldset>
        </form>
      ) : task ? (
        <div className={styles.detail} key={task.id}>
          <div className={styles.panel}>
            <h2>مشخصات کار</h2>
            <p>
              مسئول · {task.ownerName}
              {task.helperName && "   |   همکار · " + task.helperName}
            </p>
            <p>
              موعد · {dayText(task.due)} {late(task) && " · معوق"}
            </p>
            {task.description && <p>{task.description}</p>}
            {task.blocked && (
              <p className={styles.warning}>
                برای شروع، پیش‌نیاز این کار باید انجام شود.
              </p>
            )}
            {task.children > 0 && (
              <p>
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
            <form
              key={task.revision}
              className={styles.move}
              onSubmit={(e) => submit(e, "move")}
            >
              <label>
                وضعیت کار
                <select name="status" defaultValue={task.status}>
                  {Object.entries(states).map(([key, label]) => (
                    <option
                      key={key}
                      value={key}
                      disabled={
                        (task.blocked && key !== "todo") ||
                        (key === "done" && task.completed < task.children)
                      }
                    >
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={busy || task.blocked}>ثبت وضعیت</button>
            </form>
          </div>
          <div className={styles.panel}>
            <h2>یادداشت‌ها و فایل‌ها</h2>
            {task.notes.map((note) => (
              <article key={note.revision}>
                <strong>{note.author}</strong>
                <small>{date(note.createdAt)}</small>
                <p>{note.comment}</p>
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
            <form
              onSubmit={(e) => submit(e, "note")}
              onChange={() => setDirty(true)}
            >
              <fieldset disabled={busy}>
                <label>
                  یادداشت جدید
                  <textarea name="comment" rows={3} maxLength={2000} />
                </label>
                <AttachmentPicker key={task.notes.length} />
                <div>
                  <button>ثبت یادداشت و پیوست</button>
                </div>
              </fieldset>
            </form>
          </div>
        </div>
      ) : (
        <p>این کار در دسترس شما نیست.</p>
      )}
    </section>
  );
}
