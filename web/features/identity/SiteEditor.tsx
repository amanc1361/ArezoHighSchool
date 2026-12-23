"use client";
import { useState } from "react";
import type { SiteContent, SiteDocument } from "../public-site/content";
type Work = SiteContent["works"][number];
const tabs = [
  ["branding", "نشان و هویت"],
  ["hero", "معرفی صفحهٔ اصلی"],
  ["contact", "اطلاعات تماس"],
  ["texts", "متن صفحات"],
  ["navigation", "منو"],
  ["works", "نگارخانه"],
  ["programs", "رشته‌ها"],
  ["events", "رویدادها"],
] as const;
export function SiteEditor({
  initial,
  canPublish,
  center="school",
}: {
  initial: SiteDocument;
  canPublish: boolean;
  center?:string;
}) {
  const [doc, D] = useState(initial),
    [tab, T] = useState<(typeof tabs)[number][0]>("texts"),
    [selected, S] = useState(0),
    [search, Q] = useState(""),
    [busy, B] = useState(false),
    [message, M] = useState(""),
    [stale, X] = useState(false);
  const c = doc.content;
  const api="/api/sites/"+encodeURIComponent(center);
  function edit(update: (copy: SiteContent) => void) {
    const copy = structuredClone(c);
    update(copy);
    D({ ...doc, content: copy });
    M("تغییرات ذخیره نشده است.");
  }
  async function save(publish: boolean) {
    B(true);
    try {
      const r = await fetch(api+(publish?"/publish":"/draft"), {
        method: publish ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(doc),
      });
      if (!r.ok) {
        M((await r.json()).message);
        X(r.status === 409 || r.status === 408 || r.status >= 500);
        return;
      }
      D({ ...doc, revision: doc.revision + 1 });
      M(publish ? "محتوا منتشر شد." : "پیش‌نویس ذخیره شد.");
    } catch {
      M("ارتباط قطع شد. پیش از ارسال مجدد بازخوانی کنید.");
      X(true);
    } finally {
      B(false);
    }
  }
  function field(
    label: string,
    value: string,
    change: (value: string) => void,
    multiline = false,
  ) {
    return (
      <label className="cms-field">
        {label}
        {multiline ? (
          <textarea
            value={value}
            onChange={(e) => change(e.target.value)}
            rows={4}
          />
        ) : (
          <input value={value} onChange={(e) => change(e.target.value)} />
        )}
      </label>
    );
  }
  const textEntries = Object.entries(c.texts)
    .filter(
      ([id]) =>
        ![
          "copy16",
          "copy17",
          "copy18",
          "copy19",
          "copy20",
          "copy21",
          "copy22",
        ].includes(id),
    )
    .filter(([, t]) => t.label.includes(search) || t.section.includes(search));
  const items =
    (tab === "branding" || tab === "hero" || tab === "contact")
      ? [{ id: "identity", title: tab==="branding"?"نشان اصلی و نشان پاورقی":tab==="hero"?"تصویر معرفی صفحهٔ اصلی":"راه‌های تماس با مجموعه", subtitle: "" }]
      : tab === "texts"
        ? textEntries.map(([id, t]) => ({
            id,
            title: t.label,
            subtitle: ({Header:"سربرگ سایت",Gallery:"نگارخانه",Contact:"تماس"} as Record<string,string>)[t.section]||t.section,
          }))
        : tab === "navigation"
          ? c.navigation.map((n, i) => ({
              id: String(i),
              title: n[1],
              subtitle: n[0],
            }))
          : c[tab].map((item, i) => ({
              id: String(i),
              title: item.title,
              subtitle: "",
            }));
  const index = Math.min(selected, Math.max(0, items.length - 1)),
    item = items[index];
  function add() {
    edit((copy) => {
      if (tab === "navigation") copy.navigation.push(["/about", "پیوند جدید"]);
      if (tab === "works")
        copy.works.push({
          title: "اثر جدید",
          category: "نقاشی",
          description: "",
          medium: "",
          image: "/assets/art.webp",
        });
      if (tab === "programs")
        copy.programs.push({ title: "رشتهٔ جدید", description: "", art: 0 });
      if (tab === "events")
        copy.events.push({
          title: "رویداد جدید",
          description: "",
          href: "/news",
        });
    });
    S(items.length);
  }
  return (
    <section className="cms-editor">
      <div className="cms-actions">
        <p>محتوای عمومی سایت · نسخهٔ {doc.revision.toLocaleString("fa")}</p>
        <div>
          <a href={"/site-preview?center="+encodeURIComponent(center)} target="_blank" rel="noreferrer">
            پیش‌نمایش پیش‌نویس ذخیره‌شده ↗
          </a>
          <button
            type="button"
            className="secondary-action"
            disabled={busy || stale}
            onClick={() => save(false)}
          >
            ذخیرهٔ پیش‌نویس
          </button>
          {canPublish && (
            <button
              type="button"
              disabled={busy || stale}
              onClick={() => save(true)}
            >
              انتشار در سایت
            </button>
          )}
        </div>
      </div>
      <nav className="cms-tabs" aria-label="بخش‌های محتوا">
        {tabs.map(([key, title]) => (
          <button
            type="button"
            aria-pressed={tab === key}
            key={key}
            onClick={() => {
              T(key);
              S(0);
              Q("");
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      <div className="cms-grid">
        <aside className="cms-list">
          {tab === "texts" ? (
            <label>
              جست‌وجوی متن
              <input
                value={search}
                onChange={(e) => {
                  Q(e.target.value);
                  S(0);
                }}
                placeholder="عنوان یا متن صفحه"
              />
            </label>
          ) : !(tab === "branding" || tab === "hero" || tab === "contact") ? (
            <button type="button" onClick={add}>
              افزودن {tabs.find((t) => t[0] === tab)?.[1]}
            </button>
          ) : null}
          {items.map((i, n) => (
            <button
              type="button"
              key={i.id}
              aria-pressed={n === index}
              onClick={() => S(n)}
            >
              <strong>{i.title}</strong>
              <small>{i.subtitle}</small>
            </button>
          ))}
        </aside>
        <fieldset className="cms-fields" disabled={busy || stale}>
          {!item ? (
            <p>موردی پیدا نشد.</p>
          ) : (
            <>
              <h2>{item.title}</h2>
              {tab==="contact"&&<>
                {field("شمارهٔ تماس",c.contact.phone,(v)=>edit((copy)=>{copy.contact.phone=v}))}
                {field("ایمیل دفتر",c.contact.email,(v)=>edit((copy)=>{copy.contact.email=v}))}
                {field("نشانی",c.contact.address,(v)=>edit((copy)=>{copy.contact.address=v}),true)}
                {field("ساعت مراجعه",c.contact.hours,(v)=>edit((copy)=>{copy.contact.hours=v}))}
              </>}
              {tab==="hero"&&<>
                <p>تصویر را از نگارخانه بارگذاری و نشانی آن را اینجا قرار دهید. خالی‌بودن این مقدار، تصویر پیش‌فرض مجموعه را نگه می‌دارد.</p>
                {field("نشانی تصویر معرفی",c.hero.image,(v)=>edit((copy)=>{copy.hero.image=v}))}
                {field("توضیح تصویر",c.hero.alt,(v)=>edit((copy)=>{copy.hero.alt=v}))}
              </>}
              {tab === "branding" && (
                <>
                  {field("نشان اصلی", c.branding.identity, (v) =>
                    edit((copy) => {
                      copy.branding.identity = v;
                    }),
                  )}
                  {field("نشان پاورقی", c.branding.logo, (v) =>
                    edit((copy) => {
                      copy.branding.logo = v;
                    }),
                  )}
                  <img
                    className="cms-image"
                    src={c.branding.identity}
                    alt="نشان اصلی"
                  />
                </>
              )}
              {tab === "texts" &&
                field(
                  "متن قابل نمایش",
                  c.texts[item.id as keyof typeof c.texts].value,
                  (value) =>
                    edit((copy) => {
                      copy.texts[item.id as keyof typeof c.texts].value = value;
                    }),
                  true,
                )}
              {tab === "navigation" && (
                <>
                  {field("عنوان پیوند", c.navigation[index][1], (v) =>
                    edit((copy) => {
                      copy.navigation[index][1] = v;
                    }),
                  )}
                  {field("مسیر صفحه", c.navigation[index][0], (v) =>
                    edit((copy) => {
                      copy.navigation[index][0] = v;
                    }),
                  )}
                </>
              )}
              {tab === "works" && (
                <>
                  {(
                    [
                      "title",
                      "category",
                      "medium",
                      "description",
                      "image",
                    ] as (keyof Work)[]
                  ).map((key, n) => (
                    <div key={key}>
                      {field(
                        [
                          "عنوان اثر",
                          "دسته‌بندی",
                          "تکنیک",
                          "توضیح اثر",
                          "نشانی تصویر",
                        ][n],
                        c.works[index][key],
                        (v) =>
                          edit((copy) => {
                            copy.works[index][key] = v;
                          }),
                        key === "description",
                      )}
                    </div>
                  ))}
                  <img
                    className="cms-image"
                    src={c.works[index].image}
                    alt={c.works[index].title}
                  />
                  <label className="cms-field">
                    بارگذاری تصویر
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const data = new FormData();
                        data.set("image", file);
                        B(true);
                        try {
                          const r = await fetch(api+"/media", {
                            method: "POST",
                            body: data,
                          });
                          if (!r.ok) {
                            M((await r.json()).message);
                            return;
                          }
                          const result = await r.json();
                          edit((copy) => {
                            copy.works[index].image = result.url;
                          });
                        } catch {
                          M("بارگذاری انجام نشد.");
                        } finally {
                          B(false);
                        }
                      }}
                    />
                  </label>
                </>
              )}
              {tab === "programs" && (
                <>
                  {field("عنوان رشته", c.programs[index].title, (v) =>
                    edit((copy) => {
                      copy.programs[index].title = v;
                    }),
                  )}
                  {field(
                    "معرفی رشته",
                    c.programs[index].description,
                    (v) =>
                      edit((copy) => {
                        copy.programs[index].description = v;
                      }),
                    true,
                  )}
                  <label className="cms-field">
                    تصویر رشته
                    <select
                      value={c.programs[index].art}
                      onChange={(e) =>
                        edit((copy) => {
                          copy.programs[index].art = Number(e.target.value);
                        })
                      }
                    >
                      {c.works.map((w, i) => (
                        <option value={i} key={i}>
                          {w.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {tab === "events" && (
                <>
                  {field("عنوان رویداد", c.events[index].title, (v) =>
                    edit((copy) => {
                      copy.events[index].title = v;
                    }),
                  )}
                  {field(
                    "متن رویداد",
                    c.events[index].description,
                    (v) =>
                      edit((copy) => {
                        copy.events[index].description = v;
                      }),
                    true,
                  )}
                  {field("پیوند مرتبط", c.events[index].href, (v) =>
                    edit((copy) => {
                      copy.events[index].href = v;
                    }),
                  )}
                </>
              )}
              {!["texts","branding","hero","contact"].includes(tab) && (
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => {
                    if (
                      tab === "works" &&
                      (c.works.length === 1 ||
                        c.programs.some((p) => p.art === index))
                    ) {
                      M(
                        "این اثر در صفحهٔ رشته استفاده شده است. ابتدا تصویر رشته را تغییر دهید.",
                      );
                      return;
                    }
                    edit((copy) => {
                      if (tab === "navigation")
                        copy.navigation.splice(index, 1);
                      if (tab === "events") copy.events.splice(index, 1);
                      if (tab === "programs") copy.programs.splice(index, 1);
                      if (tab === "works") {
                        copy.works.splice(index, 1);
                        copy.programs.forEach((p) => {
                          if (p.art > index) p.art--;
                        });
                      }
                    });
                    S(Math.max(0, index - 1));
                  }}
                >
                  حذف این مورد از پیش‌نویس
                </button>
              )}
            </>
          )}
        </fieldset>
      </div>
      <div className="cms-status" role="status">
        {message || "برای ویرایش، یک مورد از فهرست انتخاب کنید."}
        {stale && (
          <button type="button" onClick={() => location.reload()}>
            بازخوانی محتوا
          </button>
        )}
      </div>
    </section>
  );
}
