import type { ReactNode } from "react";
import "./pagination.css";
export function PaginationSurface({
  page,
  total,
  size,
  label,
  previous,
  next,
}: {
  page: number;
  total: number;
  size: number;
  label: string;
  previous: ReactNode;
  next: ReactNode;
}) {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)));
  if (page <= 1 && pages <= 1) return null;
  return (
    <nav className="ui-pagination" aria-label={label}>
      <div className="ui-pagination-action">{previous}</div>
      <span className="ui-pagination-position">
        {page > pages ? (
          <>صفحهٔ {page.toLocaleString("fa")} · بدون نتیجه</>
        ) : (
          <>
            صفحهٔ <strong>{page.toLocaleString("fa")}</strong> از{" "}
            {pages.toLocaleString("fa")}
          </>
        )}
      </span>
      <div className="ui-pagination-action">{next}</div>
    </nav>
  );
}
