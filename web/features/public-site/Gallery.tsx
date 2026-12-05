"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useSiteContent } from "./ContentProvider";

export function Showcase() {
  const content = useSiteContent();
  const { works } = content;
  const wrap = (i: number) => (i + works.length) % works.length;
  const [slide, select] = useState(0);
  const start = useRef<number | null>(null);
  return (
    <section className="stage" aria-label={content.texts.copy9.value}>
      <div className="stage-header">
        <strong>{content.texts.copy10.value}</strong>
        <a href="/gallery">{content.texts.copy11.value}</a>
      </div>
      <div
        className="slides"
        onTouchStart={(e) => {
          start.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (start.current === null) return;
          const dx = e.changedTouches[0].clientX - start.current;
          start.current = null;
          if (Math.abs(dx) > 48) select(wrap(slide + (dx > 0 ? 1 : -1)));
        }}
      >
        {(works.length >= 5 ? [-2, -1, 0, 1, 2] : works.map((_, i) => i)).map(
          (offset) => {
            const i = wrap(slide + offset),
              w = works[i];
            return (
              <button
                key={i}
                className={"slide " + (offset === 0 ? "selected" : "")}
                style={{ "--turn": offset * -7 + "deg" } as CSSProperties}
                aria-label={w.title}
                onClick={() =>
                  offset === 0 ? location.assign("/art/" + i) : select(i)
                }
              >
                <img src={w.image} alt={w.title} />
                {offset === 0 && (
                  <span className="caption">
                    <b>{w.title}</b>
                    <small>
                      {w.category} {content.texts.copy12.value}
                    </small>
                  </span>
                )}
              </button>
            );
          },
        )}
      </div>
      <div className="row stage-controls">
        <button
          className="round"
          aria-label={content.texts.copy13.value}
          onClick={() => select(wrap(slide - 1))}
        >
          ‹
        </button>
        <span className="stage-count" aria-live="polite">
          {(slide + 1).toLocaleString("fa")} از{" "}
          {works.length.toLocaleString("fa")}
        </span>
        <button
          className="round"
          aria-label={content.texts.copy15.value}
          onClick={() => select(wrap(slide + 1))}
        >
          ›
        </button>
      </div>
    </section>
  );
}
function useFavorites() {
  const [items, set] = useState<number[]>([]);
  useEffect(() => {
    try {
      const v: unknown = JSON.parse(
        localStorage.getItem("arezo.public.favorites") || "[]",
      );
      if (Array.isArray(v)) set(v.filter(Number.isInteger));
    } catch {}
  }, []);
  function toggle(i: number) {
    const next = items.includes(i)
      ? items.filter((j) => j !== i)
      : [...items, i];
    set(next);
    try {
      localStorage.setItem("arezo.public.favorites", JSON.stringify(next));
    } catch {}
  }
  return { items, toggle };
}
const normalize = (s: string) =>
  s.replaceAll("ي", "ی").replaceAll("ك", "ک").trim();
export function Gallery() {
  const content = useSiteContent();
  const { works } = content;
  const wrap = (i: number) => (i + works.length) % works.length;
  const [filter, F] = useState(content.texts.copy20.value),
    [text, T] = useState(""),
    [saved, S] = useState(false);
  const { items } = useFavorites();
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
            <a className="artcard card-link" key={i} href={"/art/" + i}>
              <img src={w.image} alt={w.title} />
              <div className="art-info">
                <span className="label">{w.category}</span>
                <h3>{w.title}</h3>
              </div>
            </a>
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
  const { works } = content;
  const wrap = (i: number) => (i + works.length) % works.length;
  const w = works[index],
    { items, toggle } = useFavorites(),
    dialog = useRef<HTMLDialogElement>(null);
  return (
    <div className="split">
      <div className="dark-panel">
        <img src={w.image} alt={w.title} />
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
          <a className="btn outline" href={"/art/" + wrap(index - 1)}>
            {content.texts.copy30.value}
          </a>
          <a className="btn outline" href="/gallery">
            {content.texts.copy31.value}
          </a>
          <a className="btn outline" href={"/art/" + wrap(index + 1)}>
            {content.texts.copy32.value}
          </a>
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
