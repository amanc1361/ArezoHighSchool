import type { ReactNode } from "react";

/* Shared visual primitives for the analysis pages (rendering only).
   Brand palette: purple #712272 / #90278e, yellow #fff100, paper #f8f6f0,
   ink #241938, blue #155c98, lavender #efe9fa. */

export const fa = (n: number, digits = 1) =>
  n.toLocaleString("fa", { maximumFractionDigits: digits });

export const clampPct = (n: number) => Math.min(100, Math.max(0, n));

/** SVG donut ring with a big centre value. value is 0..100 (clamped). */
export function Donut({
  value,
  label,
  sub,
  tone = "purple",
  size = 104,
}: {
  value: number | null;
  label: ReactNode;
  sub?: string;
  tone?: "purple" | "blue" | "magenta" | "yellow";
  size?: number;
}) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const filled = value === null ? 0 : (clampPct(value) / 100) * c;
  return (
    <div className="av-donut" style={{ inlineSize: size, blockSize: size }} role="img"
      aria-label={sub ? `${sub}` : undefined}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="av-donut-track" cx="50" cy="50" r={r} />
        {value !== null && (
          <circle className={`av-donut-ring av-tone-${tone}`} cx="50" cy="50" r={r}
            strokeDasharray={`${filled} ${c - filled}`} />
        )}
      </svg>
      <div className="av-donut-centre">
        <strong>{label}</strong>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}

/** Horizontal stacked bar; segments carry their own counts for the legend. */
export function StackBar({
  segments,
  total,
  ariaLabel,
}: {
  segments: { label: string; value: number; tone: string }[];
  total?: number;
  ariaLabel: string;
}) {
  const sum = total ?? segments.reduce((a, s) => a + s.value, 0);
  return (
    <div className="av-stackwrap">
      <div className="av-stack" role="img" aria-label={ariaLabel}>
        {sum > 0 &&
          segments.filter((s) => s.value > 0).map((s) => (
            <span key={s.label} className={`av-stack-seg av-seg-${s.tone}`}
              style={{ inlineSize: `${(s.value / sum) * 100}%` }} title={`${s.label}: ${fa(s.value, 0)}`} />
          ))}
        {sum <= 0 && <span className="av-stack-seg av-seg-none" style={{ inlineSize: "100%" }} />}
      </div>
      <ul className="av-legend">
        {segments.map((s) => (
          <li key={s.label}>
            <i className={`av-dot av-seg-${s.tone}`} aria-hidden="true" />
            {s.label} <b>{fa(s.value, 0)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Difficulty bucket from a success percent (correct% or mean%). */
export function difficulty(pct: number | null): "easy" | "medium" | "hard" | "none" {
  if (pct === null) return "none";
  if (pct >= 70) return "easy";
  if (pct >= 40) return "medium";
  return "hard";
}
export const difficultyLabel = { easy: "آسان", medium: "متوسط", hard: "سخت", none: "بدون داده" } as const;
