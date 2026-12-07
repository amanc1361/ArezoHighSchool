"use client";
export type QuickFilter = { value: string; label: string; count: number };
export function QuickFilters({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: QuickFilter[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <nav className="report-quick-filters" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          onClick={() => onChange(item.value)}
        >
          <span>{item.label}</span>
          <strong>{item.count.toLocaleString("fa")}</strong>
        </button>
      ))}
    </nav>
  );
}
