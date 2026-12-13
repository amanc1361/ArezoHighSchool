"use client";
import { useEffect, useState } from "react";
import { states } from "../notifications/types";
import { read, type Detail, type Command } from "./types";
import styles from "./register.module.css";

export function RegisterStatus({
  data,
  root,
  locked,
  send,
}: {
  data: Detail;
  root: string;
  locked: boolean;
  send: (cmd: Command) => Promise<void>;
}) {
  const { session: s, instructors, notice } = data;
  const [editing, edit] = useState(false),
    [selected, select] = useState("");
  const lead = s.leadName || (s.teachers.length === 1 ? s.teachers[0] : "");
  return (
    <>
      {s.state === "scheduled" && (lead || s.registerState === "draft") && (
        <section aria-label="دبیر مسئول" className={styles.lead}>
          <div>
            <strong>دبیر مسئول</strong> {lead || "هنوز تعیین نشده"}
            {!lead && (
              <small>
                اولین دبیری که حضور و غیاب را ذخیره کند، مسئول ثبت این جلسه
                می‌شود.
              </small>
            )}
          </div>
          {s.canAssign &&
            (s.leadId || s.teachers.length > 1) &&
            instructors.some((i) => i.id !== s.leadId) &&
            (!editing ? (
              <button
                type="button"
                disabled={locked}
                onClick={() => edit(true)}
              >
                {lead ? "تغییر مسئول" : "تعیین مسئول"}
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!selected || locked) return;
                  void send({
                    action: "assign",
                    leadId: selected,
                    requestId: crypto.randomUUID(),
                    expectedRevision: s.revision,
                    marks: [],
                    reason: "",
                    outcome: "",
                  });
                }}
              >
                <label>
                  مسئول ثبت جلسه
                  <select
                    required
                    disabled={locked}
                    value={selected}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">انتخاب دبیر</option>
                    {instructors
                      .filter((i) => i.id !== s.leadId)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                  </select>
                </label>
                <small>
                  پس از تأیید، سایر دبیران فقط می‌توانند دفتر را مشاهده کنند.
                </small>
                <div>
                  <button disabled={locked || !selected} type="submit">
                    ثبت مسئول
                  </button>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      edit(false);
                      select("");
                    }}
                  >
                    انصراف
                  </button>
                </div>
              </form>
            ))}
        </section>
      )}
      {notice && (
        <NoticeStatus initial={notice} root={root} revision={s.revision} />
      )}
    </>
  );
}

function NoticeStatus({
  initial,
  root,
  revision,
}: {
  initial: NonNullable<Detail["notice"]>;
  root: string;
  revision: number;
}) {
  const [notice, setNotice] = useState(initial),
    [error, fail] = useState(""),
    [refresh, retry] = useState(0),
    [busy, wait] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let remaining = 8;
    function schedule(n: typeof initial) {
      if (
        remaining-- > 0 &&
        n.captured &&
        (!n.expanded ||
          n.counts.some((d) => d.state === "pending" || d.state === "sending"))
      )
        timer = setTimeout(update, 4500);
    }
    async function update() {
      wait(true);
      try {
        const d = await read<Detail>(root, controller.signal);
        if (controller.signal.aborted) return;
        if (d.session.revision !== revision || !d.notice) {
          fail("دفتر تغییر کرده است. صفحه را دوباره باز کنید.");
          return;
        }
        setNotice(d.notice);
        fail("");
        schedule(d.notice);
      } catch {
        if (!controller.signal.aborted)
          fail("به‌روزرسانی وضعیت ارسال ممکن نشد.");
      } finally {
        if (!controller.signal.aborted) wait(false);
      }
    }
    if (refresh) void update();
    else schedule(initial);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [initial, root, revision, refresh]);
  return (
    <section className={styles.delivery} aria-label="وضعیت اطلاع‌رسانی">
      <div>
        <strong>
          اطلاع‌رسانی{" "}
          {notice.kind === "attendance.reopened" ? "بازگشایی" : "نهایی‌سازی"}
        </strong>
        {notice.captured && (
          <button
            type="button"
            disabled={busy}
            onClick={() => retry((v) => v + 1)}
          >
            به‌روزرسانی وضعیت
          </button>
        )}
      </div>
      <div aria-live="polite">
        {error ? (
          <p role="alert">{error}</p>
        ) : !notice.captured ? (
          <p>هنگام ثبت، اطلاع‌رسانی این رویداد فعال نبود.</p>
        ) : !notice.expanded ? (
          <p>در صف بررسی مخاطبان</p>
        ) : (
          notice.channels.map((channel) => {
            const counts = notice.counts.filter((d) => d.channel === channel);
            return (
              <div key={channel}>
                <b>{channel === "sms" ? "پیامک" : "اعلان داخل برنامه"}</b>
                {counts.length ? (
                  counts.map((d) => (
                    <span key={d.state}>
                      {d.count.toLocaleString("fa")}{" "}
                      {states[d.state] || d.state}
                    </span>
                  ))
                ) : (
                  <span>مخاطب واجد شرایطی نبود.</span>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
