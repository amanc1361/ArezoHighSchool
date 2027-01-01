import Link from "next/link";
import { fa } from "../charts/format";

export type InsightPoint = {
  id: string;
  label: string;
  value: number | null;
  count: number;
  total?: number;
  href?: string;
};

const PURPLE = "#712272";
const MAGENTA = "#90278e";
const BLUE = "#155c98";
const YELLOW = "#fff100";
const LAVENDER = "#efe9fa";

export function ChartEmpty({ hint }: { hint: string }) {
  return (
    <div className="ins-empty" role="status">
      <span className="ins-empty-icon" aria-hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" opacity=".45" />
          <path d="m4 14 5-4 4 3 6-6" />
        </svg>
      </span>
      <div>
        <strong>هنوز داده‌ای نیست</strong>
        <p>{hint}</p>
      </div>
    </div>
  );
}

function CardHead({ title, sub, badge }: { title: string; sub: string; badge?: string }) {
  return (
    <header className="ins-card-head">
      <div>
        <h2>{title}</h2>
        <p>{sub}</p>
      </div>
      {badge && <span className="ins-badge">{badge}</span>}
    </header>
  );
}

/* ---------- Trend: gradient area + smooth line ---------- */
export function TrendChart({
  title,
  sub,
  points,
  mean,
}: {
  title: string;
  sub: string;
  points: InsightPoint[];
  mean: number | null;
}) {
  const valid = points.filter((p) => p.value !== null);
  if (!valid.length)
    return (
      <section className="ins-card">
        <CardHead title={title} sub={sub} />
        <ChartEmpty hint="در این بازه نمرهٔ منتشرشده‌ای ثبت نشده است؛ بازه یا محدوده را تغییر دهید." />
      </section>
    );
  const W = 760, H = 252, L = 44, R = 18, T = 26, B = 34;
  const values = valid.map((p) => p.value as number);
  const low = Math.min(0, ...values);
  const high = Math.max(100, ...values);
  const span = high - low || 1;
  const x = (i: number) =>
    points.length === 1 ? (L + W - R) / 2 : L + ((W - L - R) * i) / (points.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - (v - low) / span);
  const base = y(Math.max(low, 0));

  // smooth path per contiguous segment (nulls break the line, never become zero)
  const segments: { line: string; area: string }[] = [];
  let run: { px: number; py: number }[] = [];
  const flush = () => {
    if (!run.length) return;
    let d = `M${run[0].px},${run[0].py}`;
    for (let i = 1; i < run.length; i++) {
      const a = run[i - 1], b = run[i], mx = (a.px + b.px) / 2;
      d += ` C${mx},${a.py} ${mx},${b.py} ${b.px},${b.py}`;
    }
    segments.push({
      line: d,
      area: `${d} L${run[run.length - 1].px},${base} L${run[0].px},${base} Z`,
    });
    run = [];
  };
  points.forEach((p, i) => {
    if (p.value === null) flush();
    else run.push({ px: x(i), py: y(p.value) });
  });
  flush();

  const ticks = [0, 25, 50, 75, 100].filter((v) => v >= low && v <= high);
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  const lastIdx = points.map((p, i) => (p.value !== null ? i : -1)).filter((i) => i >= 0).pop() ?? 0;
  const peakIdx = points.reduce(
    (best, p, i) => (p.value !== null && (points[best].value === null || p.value > (points[best].value as number)) ? i : best),
    lastIdx,
  );

  return (
    <section className="ins-card ins-trend">
      <CardHead
        title={title}
        sub={sub}
        badge={mean !== null ? `میانگین ${fa(mean)}٪` : undefined}
      />
      <div className="ins-plot" dir="ltr">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}؛ ${fa(valid.length)} نقطهٔ دارای داده`}>
          <defs>
            <linearGradient id="ins-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={MAGENTA} stopOpacity=".34" />
              <stop offset="100%" stopColor={MAGENTA} stopOpacity=".02" />
            </linearGradient>
            <linearGradient id="ins-line" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={BLUE} />
              <stop offset="55%" stopColor={PURPLE} />
              <stop offset="100%" stopColor={MAGENTA} />
            </linearGradient>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line className="ins-grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
              <text className="ins-axis" x={L - 8} y={y(v) + 4} textAnchor="end">
                {fa(v)}٪
              </text>
            </g>
          ))}
          {mean !== null && mean >= low && mean <= high && (
            <line className="ins-mean-line" x1={L} x2={W - R} y1={y(mean)} y2={y(mean)} />
          )}
          {segments.map((s, i) => (
            <path key={`a${i}`} d={s.area} fill="url(#ins-area)" />
          ))}
          {segments.map((s, i) => (
            <path key={`l${i}`} d={s.line} fill="none" stroke="url(#ins-line)" strokeWidth="3.2" strokeLinecap="round" />
          ))}
          {points.map((p, i) => {
            if (p.value === null) return null;
            const dot = (
              <>
                <circle cx={x(i)} cy={y(p.value)} r={i === lastIdx ? 6 : 4.2} className={i === lastIdx ? "ins-dot is-last" : "ins-dot"} />
                <title>{`${p.label} — ${fa(p.value)}٪ · ${fa(p.count)} نمره`}</title>
              </>
            );
            return p.href ? (
              <Link prefetch={false} key={p.id} href={p.href} aria-label={`${p.label}، ${fa(p.value)} درصد`}>{dot}</Link>
            ) : (
              <g key={p.id}>{dot}</g>
            );
          })}
          {[peakIdx, lastIdx].filter((v, i, a) => a.indexOf(v) === i).map((i) => {
            const p = points[i];
            if (p.value === null) return null;
            return (
              <g key={`tag${i}`} className="ins-tag">
                <rect x={Math.min(Math.max(x(i) - 30, L), W - R - 60)} y={Math.max(y(p.value) - 34, 2)} width="60" height="22" rx="11" />
                <text x={Math.min(Math.max(x(i) - 30, L), W - R - 60) + 30} y={Math.max(y(p.value) - 34, 2) + 15} textAnchor="middle">
                  {fa(p.value)}٪
                </text>
              </g>
            );
          })}
          {points.map((p, i) =>
            i % labelEvery === 0 || i === points.length - 1 ? (
              <text key={`x${p.id}`} className="ins-axis" x={x(i)} y={H - 10} textAnchor="middle">
                {fa(i + 1)}
              </text>
            ) : null,
          )}
        </svg>
      </div>
      <div className="ins-trend-foot">
        <span>
          <i className="ins-swatch is-line" aria-hidden /> روند نمره
        </span>
        {mean !== null && (
          <span>
            <i className="ins-swatch is-mean" aria-hidden /> میانگین بازه
          </span>
        )}
        <span className="ins-trend-last">
          آخرین: <strong>{points[lastIdx].label}</strong> · {fa(points[lastIdx].value as number)}٪
          {points[lastIdx].href && <Link href={points[lastIdx].href as string}>جزئیات ←</Link>}
        </span>
      </div>
      <details className="ins-data">
        <summary>داده‌های دقیق نمودار</summary>
        <ul>
          {points.map((p) => (
            <li key={p.id}>
              {p.href ? <Link href={p.href}>{p.label}</Link> : <span>{p.label}</span>}
              <bdi>{p.value === null ? "دادهٔ ناکافی" : `${fa(p.value)}٪`}</bdi>
              <small>{fa(p.count)} نمره</small>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/* ---------- Ranked comparison bars ---------- */
export function RankBars({
  title,
  sub,
  points,
  emptyHint,
}: {
  title: string;
  sub: string;
  points: InsightPoint[];
  emptyHint: string;
}) {
  const ranked = [...points].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  const hasData = ranked.some((p) => p.value !== null);
  return (
    <section className="ins-card">
      <CardHead title={title} sub={sub} badge={hasData ? `${fa(ranked.length)} گروه` : undefined} />
      {!hasData ? (
        <ChartEmpty hint={emptyHint} />
      ) : (
        <ul className="ins-rank">
          {ranked.map((p, i) => (
            <li key={p.id} className={p.value === null ? "is-null" : undefined}>
              <span className="ins-rank-no" aria-hidden>{fa(i + 1)}</span>
              <div className="ins-rank-main">
                <div className="ins-rank-top">
                  {p.href ? <Link href={p.href}>{p.label}</Link> : <strong>{p.label}</strong>}
                  <bdi className="ins-rank-val">{p.value === null ? "دادهٔ ناکافی" : `${fa(p.value)}٪`}</bdi>
                </div>
                <div className="ins-track" aria-hidden>
                  {p.value !== null && (
                    <span
                      className={p.value < 0 ? "is-negative" : i === 0 ? "is-top" : undefined}
                      style={{ width: `${Math.min(100, Math.abs(p.value))}%` }}
                    />
                  )}
                </div>
                <small>
                  {fa(p.count)} نمرهٔ معتبر{p.total !== undefined && p.total !== p.count ? ` از ${fa(p.total)} نتیجه` : ""}
                  {p.value !== null && p.value < 0 ? " · مقدار منفی" : ""}
                </small>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- Score distribution histogram ---------- */
const BAND_COLORS = [BLUE, "#7b5ea7", PURPLE, MAGENTA, "#b03a9e", "#c9a227"];
export function Histogram({ points, scored }: { points: InsightPoint[]; scored: number }) {
  const counts = points.map((p) => p.count);
  const max = Math.max(0, ...counts);
  return (
    <section className="ins-card">
      <CardHead
        title="توزیع نمره‌ها"
        sub="چند نمره در هر بازه قرار گرفته است"
        badge={scored ? `${fa(scored)} نمره` : undefined}
      />
      {!max ? (
        <ChartEmpty hint="هنوز نمرهٔ منتشرشده‌ای برای توزیع وجود ندارد." />
      ) : (
        <div className="ins-hist" role="img" aria-label={`توزیع ${fa(scored)} نمره در ${fa(points.length)} بازه`}>
          {points.map((p, i) => {
            const share = scored ? Math.round((p.count / scored) * 100) : 0;
            return (
              <div key={p.id} className={`ins-hist-col${p.count === max && max > 0 ? " is-max" : ""}`}>
                <span className="ins-hist-count">
                  {fa(p.count)}
                  {p.count > 0 && <small>{fa(share)}٪</small>}
                </span>
                <div className="ins-hist-bar-wrap">
                  <span
                    className="ins-hist-bar"
                    style={{
                      height: `${Math.max(p.count ? 7 : 2, (p.count / max) * 100)}%`,
                      background: p.count
                        ? `linear-gradient(180deg, ${BAND_COLORS[i % BAND_COLORS.length]}, ${PURPLE})`
                        : LAVENDER,
                    }}
                  />
                </div>
                <span className="ins-hist-label">{p.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ---------- Donut: scored vs pending ---------- */
export function ScoreDonut({ scored, pending }: { scored: number; pending: number }) {
  const total = scored + pending;
  const r = 52, c = 2 * Math.PI * r;
  const frac = total ? scored / total : 0;
  return (
    <section className="ins-card ins-donut-card">
      <CardHead title="پوشش نمره‌ها" sub="سهم نمره‌های منتشرشده از کل نتایج" />
      {!total ? (
        <ChartEmpty hint="نتیجه‌ای در این بازه ثبت نشده است." />
      ) : (
        <div className="ins-donut-wrap">
          <div className="ins-donut" dir="ltr">
            <svg viewBox="0 0 132 132" role="img" aria-label={`${fa(Math.round(frac * 100))} درصد نمره‌ها منتشر شده است`}>
              <circle cx="66" cy="66" r={r} fill="none" stroke={LAVENDER} strokeWidth="17" />
              <circle
                cx="66" cy="66" r={r} fill="none"
                stroke={MAGENTA} strokeWidth="17" strokeLinecap="round"
                strokeDasharray={`${Math.max(0, frac * c - 3)} ${c}`}
                transform="rotate(-90 66 66)"
              />
              <circle
                cx="66" cy="66" r={r} fill="none"
                stroke={YELLOW} strokeWidth="17" strokeLinecap="round"
                strokeDasharray={`2.5 ${c}`}
                strokeDashoffset={-Math.max(0, frac * c - 3)}
                transform="rotate(-90 66 66)"
                opacity={frac > 0.02 && frac < 0.98 ? 1 : 0}
              />
            </svg>
            <div className="ins-donut-center">
              <strong>{fa(Math.round(frac * 100))}٪</strong>
              <small>منتشرشده</small>
            </div>
          </div>
          <ul className="ins-donut-legend">
            <li>
              <i className="is-scored" aria-hidden />
              <span>نمرهٔ منتشرشده</span>
              <bdi>{fa(scored)}</bdi>
            </li>
            <li>
              <i className="is-pending" aria-hidden />
              <span>بدون نمرهٔ قابل محاسبه</span>
              <bdi>{fa(pending)}</bdi>
            </li>
            <li className="is-total">
              <span>کل نتایج</span>
              <bdi>{fa(total)}</bdi>
            </li>
          </ul>
        </div>
      )}
    </section>
  );
}
