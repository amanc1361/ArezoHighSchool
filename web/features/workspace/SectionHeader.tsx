import type { ReactNode } from "react";
import "./list-panel.css";
export function SectionHeader({
  title,
  description,
  count,
  countLabel = "مورد",
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  count?: number;
  countLabel?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="ui-section-header">
      <div className="ui-section-main">
        <h2>{title}</h2>
        {typeof count === "number" && (
          <span className="ui-section-count">
            <strong>{count.toLocaleString("fa")}</strong> {countLabel}
          </span>
        )}
        {description && (
          <details className="ui-section-help">
            <summary>راهنمای این بخش</summary>
            <p>{description}</p>
          </details>
        )}
      </div>
      {actions && <div className="ui-section-actions">{actions}</div>}
    </div>
  );
}
