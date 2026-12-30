"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { kinds, type Kind } from "./formats";
import type { QuestionPage, QuestionVersion } from "./server";
import "./mobile-bank.css";

type Item = QuestionPage["items"][number];
type Detail = {
  difficulty: "easy" | "medium" | "hard";
  source: string;
  subject: string;
  topic: string;
};
const LEVELS: Record<Detail["difficulty"], string> = {
  easy: "آسان",
  medium: "متوسط",
  hard: "دشوار",
};
/** تستی = choice/truth/matching families; تشریحی = written/text families. */
function familyLabel(kind: string) {
  const family = kinds[(kind || "single_choice") as Kind]?.family;
  return family === "written" || family === "text" ? "تشریحی" : "تستی";
}

/**
 * Mobile question bank: chip filters + cards. Level/source are not part of
 * the list payload, so on mobile each visible question's detail is fetched
 * (page size is 10) to show its real level and source — nothing invented.
 */
export function MobileBank({
  center,
  items,
  shared,
  canCreate,
  root,
}: {
  center: string;
  items: Item[];
  shared: boolean;
  canCreate: boolean;
  root: string;
}) {
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const [type, setType] = useState("");
  const [level, setLevel] = useState("");
  const [subject, setSubject] = useState("");

  useEffect(() => {
    if (!window.matchMedia("(max-width: 750px)").matches) return;
    const abort = new AbortController();
    (async () => {
      const entries = await Promise.all(
        items.map(async (item) => {
          try {
            const r = await fetch(
              "/api/centers/" +
                encodeURIComponent(center) +
                "/questions/" +
                encodeURIComponent(item.id) +
                (shared ? "?version=" + item.version : ""),
              { signal: abort.signal, cache: "no-store" },
            );
            if (!r.ok) return null;
            const v = (await r.json()) as QuestionVersion;
            return [
              item.id,
              {
                difficulty: v.content.difficulty,
                source: v.content.source,
                subject: v.content.subject,
                topic: v.content.topic,
              } satisfies Detail,
            ] as const;
          } catch {
            return null;
          }
        }),
      );
      if (abort.signal.aborted) return;
      setDetails(
        Object.fromEntries(entries.filter((e) => e !== null)),
      );
    })();
    return () => abort.abort();
  }, [center, items, shared]);

  const subjects = useMemo(
    () =>
      [
        ...new Set(
          items
            .map((i) => details[i.id]?.subject || i.subject)
            .filter(Boolean),
        ),
      ].slice(0, 8),
    [items, details],
  );
  const visible = items.filter((item) => {
    const d = details[item.id];
    if (type && familyLabel(item.kind) !== type) return false;
    if (level && d?.difficulty !== level) return false;
    if (subject && (d?.subject || item.subject) !== subject) return false;
    return true;
  });
  const filtering = Boolean(type || level || subject);

  const chip = (
    label: string,
    active: boolean,
    onClick: () => void,
  ) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <div className="qbank-mobile">
      <div className="qbank-chips" role="group" aria-label="فیلتر بانک سؤال">
        {chip("همه", !filtering, () => {
          setType("");
          setLevel("");
          setSubject("");
        })}
        {chip("تستی", type === "تستی", () =>
          setType(type === "تستی" ? "" : "تستی"),
        )}
        {chip("تشریحی", type === "تشریحی", () =>
          setType(type === "تشریحی" ? "" : "تشریحی"),
        )}
        {(Object.keys(LEVELS) as Detail["difficulty"][]).map((key) =>
          chip(LEVELS[key], level === key, () =>
            setLevel(level === key ? "" : key),
          ),
        )}
        {subjects.map((s) =>
          chip(s, subject === s, () => setSubject(subject === s ? "" : s)),
        )}
      </div>
      {filtering && (
        <p className="qbank-filter-note">
          فیلتر چیپی روی سؤال‌های همین صفحه اعمال می‌شود؛ برای جست‌وجو در همهٔ
          بانک از جست‌وجوی بالا استفاده کنید.
        </p>
      )}

      {visible.length ? (
        <ul className="qbank-cards" aria-label="سؤال‌ها">
          {visible.map((item) => {
            const d = details[item.id];
            const href =
              root + "/" + item.id + (shared ? "?version=" + item.version : "");
            return (
              <li key={item.id} className="qbank-card">
                <div className="qbank-tags">
                  <span className="qbank-tag is-type">
                    {familyLabel(item.kind)}
                  </span>
                  {d && (
                    <span className="qbank-tag is-level">
                      {LEVELS[d.difficulty]}
                    </span>
                  )}
                  {(d?.subject || item.subject) && (
                    <span className="qbank-tag is-subject">
                      {d?.subject || item.subject}
                    </span>
                  )}
                  <span className="qbank-kind">
                    {kinds[(item.kind || "single_choice") as Kind]?.label}
                  </span>
                </div>
                <Link className="qbank-prompt" href={href}>
                  {item.prompt}
                </Link>
                <p className="qbank-source">
                  {d?.source
                    ? "منبع: " + d.source
                    : "مؤلف: " +
                      item.author +
                      " · " +
                      (item.isPublic ? "عمومی دبیران" : "خصوصی")}
                  {item.hasImage ? " · تصویر مرجع دارد" : ""}
                  {item.needsMapping ? " · درس تعیین نشده" : ""}
                </p>
                <div className="qbank-actions">
                  <Link className="qbank-preview" href={href}>
                    پیش‌نمایش
                  </Link>
                  <Link
                    className="qbank-add"
                    href={
                      "/workspace/" + encodeURIComponent(center) + "/exams/new"
                    }
                  >
                    افزودن به آزمون
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="qbank-empty">
          <h2>
            {items.length
              ? "سؤالی با این فیلتر در این صفحه نیست"
              : shared
                ? "هنوز سؤال عمومی وجود ندارد"
                : "بانک سؤال شما خالی است"}
          </h2>
          {items.length ? (
            <button
              type="button"
              onClick={() => {
                setType("");
                setLevel("");
                setSubject("");
              }}
            >
              پاک‌کردن فیلترها
            </button>
          ) : null}
        </div>
      )}

      {canCreate && (
        <Link className="qbank-fab" href={root + "/new"}>
          <span aria-hidden="true">+</span> سؤال تازه
        </Link>
      )}
    </div>
  );
}
