"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { usePublicHref } from "./PublicScope";
import { useSiteContent } from "./ContentProvider";

export function Showcase() {
  const content = useSiteContent();
  const publicHref = usePublicHref();
  const { works } = content;
  const lead = content.hero.image?{...works[0],image:content.hero.image,title:content.hero.alt||works[0]?.title||"تصویر معرفی"}:works[0];
  return (
    <section className="school-hero" aria-labelledby="school-hero-title" data-enter>
      <div className="school-hero-copy">
        <h1 id="school-hero-title">{content.texts.copy3.value}</h1>
        <p className="school-hero-school">{content.texts.copy39.value}</p>
        <p>{content.texts.copy4.value}</p>
        <div className="actions">
          <Link prefetch={false} className="btn primary" href={publicHref("/programs")}>{content.texts.copy54.value}<span aria-hidden>←</span></Link>
          <Link prefetch={false} className="hero-text-link" href={publicHref("/admission")}>{content.texts.copy42.value}<span aria-hidden>←</span></Link>
        </div>
      </div>
      <div className="school-hero-art">
        {lead && <Link prefetch={false} href={publicHref("/art/0")} aria-label={lead.title}><Image src={lead.image} alt={lead.title} width={960} height={720} sizes="(max-width: 750px) calc(100vw - 40px), 50vw" loading="eager" fetchPriority="high" unoptimized={!lead.image.startsWith("/assets/")} /></Link>}
        <div className="school-hero-pair">
          {[1, 3].filter((i) => works[i]).map((i) => <Link prefetch={false} key={works[i].image} href={publicHref("/art/" + i)} aria-label={works[i].title}>
            <Image src={works[i].image} alt={works[i].title} width={480} height={320} sizes="(max-width: 750px) calc(50vw - 26px), 25vw" unoptimized={!works[i].image.startsWith("/assets/")} />
          </Link>)}
        </div>
      </div>
    </section>
  );
}
function useFavorites(scope:string) {
  const [items, set] = useState<number[]>([]);
  useEffect(() => {
    try {
      const v: unknown = JSON.parse(
        localStorage.getItem(scope==="/arezo"?"arezo.public.favorites":"arezo.public.favorites."+scope) || "[]",
      );
      if (Array.isArray(v)) set(v.filter(Number.isInteger));
    } catch {}
  }, [scope]);
  function toggle(i: number) {
    const next = items.includes(i)
      ? items.filter((j) => j !== i)
      : [...items, i];
    set(next);
    try {
      localStorage.setItem(scope==="/arezo"?"arezo.public.favorites":"arezo.public.favorites."+scope, JSON.stringify(next));
    } catch {}
  }
  return { items, toggle };
}
const normalize = (s: string) =>
  s.replaceAll("ي", "ی").replaceAll("ك", "ک").trim();
export function Gallery() {
  const content = useSiteContent();
  const publicHref = usePublicHref();
  const { works } = content;
  const [filter, F] = useState(content.texts.copy20.value),
    [text, T] = useState(""),
    [saved, S] = useState(false);
  const { items } = useFavorites(publicHref("/"));
  const results = works
    .map((w, i) => ({ w, i }))
    .filter(
      ({ w, i }) =>
        (filter === content.texts.copy21.value || filter === w.category) &&
        (!saved || items.includes(i)) &&
        normalize(
          [w.title, w.category, w.medium, w.description].join(" "),
        ).includes(normalize(text)),
    );
  return (
    <>
      <div className="filters">
        {[
          content.texts.copy22.value,
          ...new Set(works.map((w) => w.category)),
        ].map((c) => (
          <button
            key={c}
            className={"pill " + (filter === c ? "active" : "")}
            aria-pressed={filter === c}
            onClick={() => F(c)}
          >
            {c}
          </button>
        ))}
        <button
          className={"pill " + (saved ? "active" : "")}
          aria-pressed={saved}
          onClick={() => S(!saved)}
        >
          {content.texts.copy23.value}
        </button>
        <input
          value={text}
          onChange={(e) => T(e.target.value)}
          aria-label={content.texts.copy24.value}
          placeholder={content.texts.copy25.value}
        />
      </div>
      {results.length ? (
        <div className="artgrid">
          {results.map(({ w, i }) => (
            <Link prefetch={false} className="artcard card-link" key={i} href={publicHref("/art/" + i)}>
              <Image src={w.image} alt={w.title} width={640} height={560} sizes="(max-width: 750px) calc(50vw - 26px), 33vw" loading="lazy" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test(w.image)} />
              <div className="art-info">
                <span className="label">{w.category}</span>
                <h3>{w.title}</h3>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="card muted">{content.texts.copy26.value}</p>
      )}
    </>
  );
}
export function ArtDetail({ index }: { index: number }) {
  const content = useSiteContent();
  const publicHref = usePublicHref();
  const { works } = content;
  const wrap = (i: number) => (i + works.length) % works.length;
  const w = works[index],
    { items, toggle } = useFavorites(publicHref("/")),
    dialog = useRef<HTMLDialogElement>(null);
  return (
    <div className="split">
      <div className="dark-panel">
        <Image src={w.image} alt={w.title} width={960} height={840} sizes="(max-width: 750px) calc(100vw - 40px), 50vw" fetchPriority="high" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test(w.image)} />
      </div>
      <div className="details">
        <h2>{w.medium}</h2>
        <p>{w.description}</p>
        <div className="actions">
          <button className="btn primary" onClick={() => toggle(index)}>
            {items.includes(index)
              ? content.texts.copy27.value
              : content.texts.copy28.value}
          </button>
          <button className="btn" onClick={() => dialog.current?.showModal()}>
            {content.texts.copy29.value}
          </button>
        </div>
        <div className="actions section">
          <Link prefetch={false} className="btn outline" href={publicHref("/art/" + wrap(index - 1))}>
            {content.texts.copy30.value}
          </Link>
          <Link prefetch={false} className="btn outline" href={publicHref("/gallery")}>
            {content.texts.copy31.value}
          </Link>
          <Link prefetch={false} className="btn outline" href={publicHref("/art/" + wrap(index + 1))}>
            {content.texts.copy32.value}
          </Link>
        </div>
      </div>
      <dialog ref={dialog}>
        <button className="btn" onClick={() => dialog.current?.close()}>
          {content.texts.copy33.value}
        </button>
        <img src={w.image} alt={w.title} />
      </dialog>
    </div>
  );
}
