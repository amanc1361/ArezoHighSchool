"use client";
import { useSoftReload } from "../workspace/SoftReload";
import "../printing/printing.css";
import { PrintBrandLogo, PrintCenterTitle } from "../printing/PrintBrand";
import { PrintButton } from "../printing/PrintButton";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { normalizeDigits } from "../../lib/locale";
import { addDays, persian } from "../../lib/persian-date";
import { api, json, date } from "../notifications/types";
import type { components } from "../identity/schema";
import s from "./tuition.module.css";

type Schema = components["schemas"];
type Account = Schema["TuitionAccount"];
type Change = Omit<
  Schema["TuitionChange"],
  "requestId" | "enrollment" | "revision"
>;
const fa = (n: number | bigint) => n.toLocaleString("fa-IR");
const money = (n: number) => fa(n / 10);
const digits = (v: string) => v.replace(/[0-9]/g, (d) => fa(+d));
const day = (v: string) => (v ? digits(persian(v)) : "—");
const methods: Record<string, string> = {
  pos: "کارت‌خوان",
  transfer: "انتقال بانکی",
  cash: "نقدی",
};
const titles = {
  issue: "صدور شهریه",
  pay: "رسید پرداخت",
  reverse: "برگشت پرداخت",
};
const status = (a: Account) =>
  !a.gross
    ? "بدون سند"
    : !a.remaining
      ? "تسویه‌شده"
      : a.overdue
        ? "معوق"
        : "در جریان";
function Amount({
  label,
  value,
  set,
}: {
  label: string;
  value: number;
  set: (n: number) => void;
}) {
  const [invalid, setInvalid] = useState(false);
  return (
    <label>
      {label}
      <input
        aria-invalid={invalid}
        inputMode="numeric"
        autoComplete="off"
        dir="ltr"
        value={value ? money(value) : ""}
        placeholder="۰"
        onChange={(e) => {
          const raw = normalizeDigits(e.target.value).replace(/[٬,]/g, "");
          const ok = /^\d{0,15}$/.test(raw) && +raw <= 900000000000000;
          setInvalid(!ok);
          e.target.setCustomValidity(ok ? "" : "مبلغ صحیح به تومان وارد کنید.");
          if (ok) set(+raw * 10);
        }}
      />
      {invalid && (
        <small role="alert">
          فقط عدد صحیح تا ۹۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان پذیرفته می‌شود.
        </small>
      )}
    </label>
  );
}

function Editor({
  a,
  today,
  original,
  save,
  cancel,
  busy,
}: {
  a: Account;
  today: string;
  original: string;
  save: (v: Change) => void;
  cancel: () => void;
  busy: boolean;
}) {
  const issue = !a.gross;
  const [amount, setAmount] = useState(0),
    [discount, setDiscount] = useState(0),
    [method, setMethod] = useState("pos"),
    [note, setNote] = useState("");
  const [parts, setParts] = useState([{ due: today, amount: 0 }]);
  const net = amount - discount;
  function distribute(total: number, count: number) {
    const each = Math.max(0, Math.floor(total / 10 / count) * 10);
    setParts(
      Array.from({ length: count }, (_, i) => ({
        due: parts[i]?.due ?? addDays(today, i * 30),
        amount: i === count - 1 ? Math.max(0, total - each * i) : each,
      })),
    );
  }
  let left = amount;
  const allocation = a.installments
    .map((p) => {
      const share = Math.min(p.remaining, left);
      left -= share;
      return { ...p, share };
    })
    .filter((p) => p.share);
  const invalid = original
    ? note.trim().length < 3
      ? "دلیل برگشت را در حداقل سه حرف بنویسید."
      : ""
    : !amount
      ? "مبلغ را وارد کنید."
      : issue
        ? net <= 0
          ? "تخفیف باید کمتر از شهریه باشد."
          : parts.some((p, i) => !p.due || (i > 0 && p.due <= parts[i - 1].due))
            ? "سررسیدها را به ترتیب و در روزهای متفاوت انتخاب کنید."
            : parts.some((p) => !p.amount) ||
                parts.reduce((n, p) => n + p.amount, 0) !== net
              ? "مبلغ هر قسط باید مثبت و مجموع اقساط برابر شهریهٔ خالص باشد."
              : ""
        : left
          ? "مبلغ از مانده بیشتر است."
          : "";
  return (
    <form
      className={s.box}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !invalid)
          save(
            original
              ? { action: "reverse", original, reason: note }
              : issue
                ? { action: "issue", amount, discount, installments: parts }
                : { action: "pay", amount, reference: note, method },
          );
      }}
    >
      <fieldset disabled={busy}>
        <h2>
          {original
            ? "برگشت کامل رسید " + digits(original)
            : issue
              ? "تعیین شهریه"
              : "ثبت دریافت"}
        </h2>
        {original ? (
          <>
            <p>
              مبلغ{" "}
              {money(a.documents.find((d) => d.number === original)!.amount)}{" "}
              تومان به مانده اضافه می‌شود. رسید اصلی در سوابق می‌ماند.
            </p>
            <label>
              دلیل برگشت (داخلی)
              <input
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </>
        ) : issue ? (
          <>
            <div className={s.fields}>
              <Amount
                label="شهریه (تومان)"
                value={amount}
                set={(n) => {
                  setAmount(n);
                  distribute(n - discount, parts.length);
                }}
              />
              <Amount
                label="تخفیف (تومان)"
                value={discount}
                set={(n) => {
                  setDiscount(n);
                  distribute(amount - n, parts.length);
                }}
              />
              <label>
                تعداد اقساط
                <select
                  value={parts.length}
                  onChange={(e) => distribute(net, +e.target.value)}
                >
                  {Array.from({ length: 36 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {fa(i + 1)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className={s.line}>
              <strong>شهریهٔ خالص ‌ {money(Math.max(0, net))} تومان</strong>
              <button
                type="button"
                onClick={() => distribute(net, parts.length)}
              >
                تقسیم مساوی
              </button>
            </div>
            <small>
              با تغییر شهریه، تخفیف یا تعداد، مبلغ اقساط دوباره تقسیم می‌شود.
              تاریخ و مبلغ هر قسط قابل تغییر است.
            </small>
            {parts.map((p, i) => (
              <div className={s.pair} key={i}>
                <PersianDateField
                  label={"سررسید قسط " + fa(i + 1)}
                  value={p.due}
                  onChange={(due) =>
                    setParts((prev) =>
                      prev.map((v, j) => (i === j ? { ...v, due } : v)),
                    )
                  }
                />
                <Amount
                  label={"مبلغ قسط " + fa(i + 1) + " (تومان)"}
                  value={p.amount}
                  set={(n) =>
                    setParts(
                      parts.map((v, j) => (i === j ? { ...v, amount: n } : v)),
                    )
                  }
                />
              </div>
            ))}
          </>
        ) : (
          <>
            <div className={s.fields}>
              <Amount
                label="مبلغ دریافتی (تومان)"
                value={amount}
                set={setAmount}
              />
              <label>
                روش دریافت
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                >
                  {Object.entries(methods).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                کد پیگیری (اختیاری)
                <input
                  value={note}
                  maxLength={100}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            </div>
            <button type="button" onClick={() => setAmount(a.remaining)}>
              کل مانده ‌ {money(a.remaining)} تومان
            </button>
            {!invalid && (
              <div className={s.preview}>
                {allocation.map((p) => (
                  <div className={s.line} key={p.position}>
                    <span>سهم قسط {fa(p.position)}</span>
                    <b>{money(p.share)} تومان</b>
                  </div>
                ))}
                <strong>
                  مانده پس از دریافت ‌ {money(a.remaining - amount)} تومان
                </strong>
              </div>
            )}
          </>
        )}
        <small aria-live="polite">
          {invalid || (issue ? "پس از صدور، مبلغ و موعد اقساط ثابت است." : "")}
        </small>
        <div className={s.actions}>
          <button className={s.primary} disabled={!!invalid}>
            {busy
              ? "در حال ثبت…"
              : original
                ? "تأیید برگشت"
                : issue
                  ? "صدور صورتحساب"
                  : "ثبت و نمایش رسید"}
          </button>
          <button type="button" onClick={cancel}>
            انصراف
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function openAccount(id = "") {
  const url = new URL(location.href);
  if (id) url.searchParams.set("enrollment", id);
  else url.searchParams.delete("enrollment");
  window.history.pushState(null, "", url);
  window.scrollTo(0, 0);
}

function Directory({ items, staff, center }: { items: Account[]; staff: boolean; center: string }) {
  const params = useSearchParams();
  const [search, query] = useState(params.get("q") || ""),
    [filter, select] = useState(params.get("feeState") || "");
  function remember(key: string, value: string) {
    const url = new URL(location.href);
    if (value) url.searchParams.set(key, value); else url.searchParams.delete(key);
    window.history.replaceState(null, "", url);
  }
  const rows = items.filter(
    (a) =>
      (!filter || status(a) === filter) &&
      normalizeDigits([a.student, a.track, a.year].join(" ")).includes(
        normalizeDigits(search.trim()),
      ),
  );
  const total = (key: "remaining" | "paid" | "overdue") =>
    fa(rows.reduce((n, a) => n + BigInt(a[key] / 10), BigInt(0)));
  return (
    <>
      <div className={s.line}>
        <h1>{staff ? "شهریه و اقساط" : "شهریهٔ من"}</h1>
        <small>مبالغ به تومان</small>
      </div>
      {staff && (
        <div className={s.filters}>
          <input
            type="search"
            aria-label="جست‌وجوی هنرجو"
            placeholder={center === "academy" ? "نام کارآموز یا دوره" : "نام هنرجو، رشته یا سال تحصیلی"}
            value={search}
            onChange={(e) => { query(e.target.value); remember("q", e.target.value); }}
          />
          <select
            aria-label="وضعیت شهریه"
            value={filter}
            onChange={(e) => { select(e.target.value); remember("feeState", e.target.value); }}
          >
            <option value="">همهٔ وضعیت‌ها</option>
            {["معوق", "در جریان", "تسویه‌شده", "بدون سند"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
      )}
      <div className={s.box}>
        <div className={s.stats}>
          <span>
            جمع مانده<b>{total("remaining")}</b>
          </span>
          <span>
            دریافت‌شده<b>{total("paid")}</b>
          </span>
          <span>
            از مانده، معوق<b>{total("overdue")}</b>
          </span>
        </div>
        <div className={s.line}>
          <h2>ثبت‌نام‌ها ‌ ({fa(rows.length)})</h2>
          <small>ماندهٔ شهریه</small>
        </div>
        {!rows.length && (
          <p>
            {staff
              ? "ثبت‌نامی با این مشخصات پیدا نشد."
              : "هنوز صورتحسابی برای شما صادر نشده است."}
          </p>
        )}
        {rows.map((a) => (
          <button
            className={s.row}
            key={a.id}
            onClick={() => openAccount(a.id)}
          >
            <span>
              <strong>{a.student}</strong>
              <small>
                {a.year} · {a.track}
                {a.archived ? " · بایگانی" : ""}
              </small>
            </span>
            <span className={s.end}>
              <b>{a.gross ? money(a.remaining) : "—"}</b>
              <small className={a.overdue ? s.warn : ""}>{status(a)}</small>
              {a.nextDue && <small>قسط بعدی: {day(a.nextDue)}</small>}
            </span>
            <span aria-hidden>‹</span>
          </button>
        ))}
      </div>
    </>
  );
}

export function Tuition({
  center,
  grants,
}: {
  center: string;
  grants: string[];
}) {
  const id = useSearchParams().get("enrollment") || "";
  return (
    <section className={s.root} aria-label="شهریه و اقساط">
      <Ledger
        key={id}
        id={id}
        center={center}
        url={"/api/centers/" + center + "/tuition"}
        grants={grants}
      />
    </section>
  );
}

function Ledger({
  id,
  center,
  url,
  grants,
}: {
  id: string;
  center: string;
  url: string;
  grants: string[];
}) {
  const softReload = useSoftReload();
  const [data, setData] = useState<Schema["TuitionWorkspace"]>(),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, edit] = useState(""),
    [number, show] = useState("");
  const request = useRef({ key: "", id: "" });
  const endpoint = url + (id ? "?enrollment=" + encodeURIComponent(id) : "");
  useEffect(() => {
    let active = true;
    api<Schema["TuitionWorkspace"]>(endpoint)
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [endpoint]);
  const a = data?.items[0];
  async function save(change: Change) {
    if (!a || busy) return;
    setBusy(true);
    fail("");
    try {
      const key = JSON.stringify([a.revision, change]);
      if (request.current.key !== key)
        request.current = { key, id: crypto.randomUUID() };
      const res = await api<{ number: string }>(
        url,
        json("POST", {
          ...change,
          requestId: request.current.id,
          enrollment: id,
          revision: a.revision,
        }),
      );
      const fresh = await api<Schema["TuitionWorkspace"]>(endpoint);
      setData(fresh);
      edit("");
      show(res.number);
      window.scrollTo(0, 0);
    } catch (e) {
      fail(
        e instanceof Error && "status" in e
          ? e.message
          : "پاسخ کامل دریافت نشد. برای بررسی نتیجه، صورتحساب را بازخوانی کنید.",
      );
    } finally {
      setBusy(false);
    }
  }
  const alert = error && (
    <div role="alert">
      {error} <button onClick={() => softReload()}>بازخوانی</button>
    </div>
  );
  const back = <button onClick={() => openAccount()}>بازگشت به فهرست</button>;
  if (!data)
    return (
      <>
        {id && back}
        {alert || <p role="status">در حال دریافت صورتحساب…</p>}
      </>
    );
  if (!id) return <Directory items={data.items} staff={data.staff} center={center} />;
  if (!a)
    return (
      <>
        {back}
        <p>این ثبت‌نام در دسترس نیست.</p>
      </>
    );
  const doc = a.documents.find((d) => d.number === number);
  const reversed = a.documents.find((d) => d.original === number);
  const action =
    !a.archived &&
    grants.includes(a.gross ? "payments.record" : "tuition.manage") &&
    (!a.gross || a.remaining > 0);
  return (
    <>
      <div className={s.line}>
        {doc ? (
          <button
            onClick={() => {
              show("");
              edit("");
              fail("");
            }}
          >
            بازگشت به صورتحساب
          </button>
        ) : (
          back
        )}
        <small>مبالغ به تومان</small>
      </div>
      {!doc && (
        <div className={s.line}>
          <div>
            <h1>{a.student}</h1>
            <small>
              {a.year} · {a.track} {a.archived && " · بایگانی"}
            </small>
          </div>
          {action && !editing && (
            <button className={s.primary} onClick={() => edit("new")}>
              {a.gross ? "ثبت دریافت" : "تعیین شهریه"}
            </button>
          )}
        </div>
      )}
      {doc && (
        <article className={s.receipt} data-print-document data-print-kind="receipt"><PrintBrandLogo/>
          <div className={s.line}>
            <h1>
              {titles[doc.action]} ‌ {digits(number)}
            </h1>
            <small>{date(doc.createdAt)}</small>
          </div>
          <p>
            <PrintCenterTitle fallback={data.center}/> · {a.student} · {a.year} · {a.track}
          </p>
          {reversed && (
            <strong className={s.warn}>
              برگشت خورده با سند {digits(reversed.number)}
            </strong>
          )}
          {doc.original && <strong>بابت رسید {digits(doc.original)}</strong>}
          <div className={s.line}>
            <strong>
              {methods[doc.method] ||
                (doc.action === "issue" ? "شهریهٔ خالص" : "مبلغ برگشت")}
            </strong>
            <h2>
              {money(doc.amount - (doc.action === "issue" ? a.discount : 0))}{" "}
              تومان
            </h2>
          </div>
          {doc.action === "issue" && (
            <>
              <small>
                شهریه {money(a.gross)} تومان · تخفیف {money(a.discount)} تومان
              </small>
              {a.installments.map((p) => (
                <div key={p.position} className={s.line}>
                  <span>
                    قسط {fa(p.position)} · {day(p.due)}
                  </span>
                  <b>{money(p.amount)} تومان</b>
                </div>
              ))}
            </>
          )}
          {doc.allocations.map((p) => (
            <div className={s.line} key={p.position}>
              قسط {fa(p.position)}
              <b>{money(Math.abs(p.amount))} تومان</b>
            </div>
          ))}
          <footer>
            {doc.actor && <small>ثبت‌کننده ‌ {doc.actor}</small>}
            {doc.reference && <small>کد پیگیری ‌ {doc.reference}</small>}
            {doc.reason && <small>دلیل برگشت ‌ {doc.reason}</small>}
            {!editing && (
              <div className={s.actions}>
                <PrintButton key={number} label="چاپ سند / ذخیرهٔ PDF" />
                {!reversed &&
                  doc.action === "pay" &&
                  grants.includes("payments.correct") && (
                    <button onClick={() => edit(number)}>برگشت پرداخت</button>
                  )}
              </div>
            )}
          </footer>
        </article>
      )}
      {!!a.gross && !doc && <section className={s.box} aria-label="خلاصهٔ شهریه و سررسید بعدی">
            <div className={s.stats}>
              <span>
                ماندهٔ شهریه<b>{money(a.remaining)}</b>
              </span>
              <span>
                پرداخت‌شده<b>{money(a.paid)}</b>
              </span>
              <span>
                معوق
                <b className={a.overdue ? s.warn : ""}>{money(a.overdue)}</b>
              </span>
            </div>
            <div className={s.nextDue}>
              <strong>{a.nextDue ? "قسط بعدی · " + day(a.nextDue) : a.remaining ? "همهٔ مانده مربوط به اقساط گذشته است" : "شهریه تسویه شده است"}</strong>
              {a.nextDue && <span>{money(a.installments.filter((p) => p.due === a.nextDue).reduce((sum, p) => sum + p.remaining, 0))} تومان ماندهٔ این سررسید</span>}
            </div>
            <progress
              aria-label="سهم پرداخت‌شده"
              value={a.paid}
              max={a.gross - a.discount}
            />
            <small>
              شهریه ‌ {money(a.gross)} · تخفیف ‌ {money(a.discount)} · خالص ‌{" "}
              {money(a.gross - a.discount)}
            </small>
      </section>}
      {editing && (
        <Editor
          a={a}
          today={data.today}
          original={editing === "new" ? "" : editing}
          save={save}
          cancel={() => {
            edit("");
            fail("");
          }}
          busy={busy}
        />
      )}
      {alert}
      {!a.gross && !editing && (
        <p>هنوز شهریه‌ای برای این ثبت‌نام تعیین نشده است.</p>
      )}
      {!!a.gross && !doc && (
        <>
          <section className={s.box}>
            <div className={s.line}>
              <h2>اقساط</h2>
              <small>
                {a.nextDue ? "سررسید بعدی ‌ " + day(a.nextDue) : status(a)}
              </small>
            </div>
            {a.installments.map((p) => (
              <div key={p.position} className={s.part}>
                <span>
                  قسط {fa(p.position)}
                  <small>{day(p.due)}</small>
                </span>
                <span>
                  {money(p.amount)}
                  <small>پرداخت ‌ {money(p.paid)}</small>
                </span>
                <span className={s.end}>
                  {p.remaining ? "مانده ‌ " + money(p.remaining) : "تسویه‌شده"}
                  <small className={s.warn}>
                    {p.remaining > 0 && p.due < data.today && "معوق"}
                  </small>
                </span>
              </div>
            ))}
          </section>
          <section className={s.box}>
            <h2>سوابق و رسیدها</h2>
            {a.documents.map((d) => (
              <button
                key={d.number}
                className={s.row}
                disabled={!!editing}
                onClick={() => {
                  show(d.number);
                  window.scrollTo(0, 0);
                }}
              >
                <span>
                  {titles[d.action]} ‌ {digits(d.number)}{" "}
                  {a.documents.some((r) => r.original === d.number) &&
                    " (برگشت خورده)"}
                  <small>{date(d.createdAt)}</small>
                </span>
                <b>{money(d.amount)}</b>
                <span aria-hidden>‹</span>
              </button>
            ))}
          </section>
        </>
      )}
    </>
  );
}
