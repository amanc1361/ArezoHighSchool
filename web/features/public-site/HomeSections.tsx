"use client";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { SiteContent } from "./content";
import { usePublicHref } from "./PublicScope";

export function HeroSlider({ content }: { content: SiteContent }) {
  const href = usePublicHref();
  const slides = (content.slides || []).filter((s) => s.published);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const video = useRef<HTMLVideoElement>(null);
  const n = slides.length;
  useEffect(() => { if (i >= n) setI(0); }, [n, i]);
  useEffect(() => {
    if (paused || n < 2) return;
    const t = setInterval(() => setI((v) => (v + 1) % n), 6000);
    return () => clearInterval(t);
  }, [paused, n, i]);
  useEffect(() => { video.current?.play().catch(() => {}); }, [i]);
  if (!n) return null;
  const s = slides[Math.min(i, n - 1)];
  const go = (d: number) => setI((v) => (v + d + n) % n);
  return (
    <section className="home-slider" aria-label="اسلایدر صفحهٔ اصلی"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {s.kind === "video"
        ? <video key={s.media} ref={video} src={s.media} autoPlay muted={muted} loop playsInline className="home-slide-media" />
        : <Image key={s.media} src={s.media} alt={s.title} className="home-slide-media" width={1320} height={880} sizes="100vw" fetchPriority="high" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test(s.media)} />}
      <div className="home-slide-shade" />
      <div className="home-slide-copy" key={i}>
        <h2>{s.title}</h2>
        {s.description && <p>{s.description}</p>}
        {s.href && <Link prefetch={false} className="btn home-slide-cta" href={href(s.href)}>بیشتر بدانید ←</Link>}
      </div>
      {n > 1 && <>
        <button type="button" className="home-slide-arrow prev" aria-label="اسلاید قبلی" onClick={() => go(-1)}>›</button>
        <button type="button" className="home-slide-arrow next" aria-label="اسلاید بعدی" onClick={() => go(1)}>‹</button>
        <div className="home-slide-dots" role="tablist" aria-label="انتخاب اسلاید">
          {slides.map((sl, k) => (
            <button key={k} type="button" role="tab" aria-selected={k === i} aria-label={"اسلاید " + (k + 1) + ": " + sl.title}
              className={k === i ? "active" : ""} onClick={() => setI(k)} />
          ))}
        </div>
      </>}
      {s.kind === "video" && (
        <button type="button" className="home-slide-sound" aria-label={muted ? "پخش صدای ویدیو" : "بی‌صدا کردن ویدیو"}
          onClick={() => setMuted((m) => !m)}>{muted ? "🔇" : "🔊"}</button>
      )}
    </section>
  );
}

export function HomeSections({ content }: { content: SiteContent }) {
  const href = usePublicHref();
  const news = (content.news || []).filter((x) => x.published);
  const notices = (content.notices || []).filter((x) => x.published);
  const works = content.works.slice(0, 4);
  return (
    <>
      {notices.length > 0 && (
        <section className="inner section home-notices" aria-labelledby="home-notices-title">
          <div className="home-section-head"><h2 id="home-notices-title">اطلاعیه‌ها</h2></div>
          <ul>
            {notices.map((x, k) => (
              <li key={k}>
                <span className="home-notice-dot" aria-hidden />
                <div><strong>{x.title}</strong>{x.description && <p>{x.description}</p>}</div>
                {x.date && <time>{x.date}</time>}
                {x.href && <Link prefetch={false} href={href(x.href)} aria-label={"مشاهدهٔ " + x.title}>←</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {news.length > 0 && (
        <section className="inner section" aria-labelledby="home-news-title">
          <div className="home-section-head">
            <h2 id="home-news-title">اخبار و رویدادها</h2>
            <Link prefetch={false} href={href("/news")}>همهٔ خبرها ←</Link>
          </div>
          <div className="home-news-grid">
            {news.slice(0, 3).map((x, k) => (
              <Link prefetch={false} key={k} className="home-news-card" href={href(x.href || "/news")}>
                {x.image && <Image src={x.image} alt="" width={640} height={400} sizes="(max-width: 750px) calc(100vw - 40px), 33vw" loading="lazy" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test(x.image)} />}
                <div>
                  {x.date && <time>{x.date}</time>}
                  <h3>{x.title}</h3>
                  {x.description && <p>{x.description}</p>}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
      {works.length > 0 && (
        <section className="inner section" aria-labelledby="home-gallery-title">
          <div className="home-section-head">
            <h2 id="home-gallery-title">نگارخانه</h2>
            <Link prefetch={false} href={href("/gallery")}>همهٔ آثار ←</Link>
          </div>
          <div className="home-gallery-grid">
            {works.map((w, k) => (
              <Link prefetch={false} key={k} href={href("/art/" + k)}>
                <Image src={w.image} alt={w.title} width={640} height={560} sizes="(max-width: 750px) calc(50vw - 26px), 25vw" loading="lazy" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test(w.image)} />
                <span>{w.title}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
