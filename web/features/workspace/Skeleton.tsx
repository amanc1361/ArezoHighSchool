/** Section-shaped loading placeholders (styles in perf.css). */
export function SkeletonCards({ count = 4, label }: { count?: number; label: string }) {
  return (
    <div className="perf-skeleton" role="status" aria-label={label}>
      <div className="perf-skeleton-cards" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div className="perf-skeleton-card" key={i} />
        ))}
      </div>
    </div>
  );
}

export function SkeletonRows({ count = 4, label }: { count?: number; label: string }) {
  return (
    <div className="perf-skeleton" role="status" aria-label={label}>
      <div className="perf-skeleton-rows" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div className="perf-skeleton-row" key={i} />
        ))}
      </div>
    </div>
  );
}
