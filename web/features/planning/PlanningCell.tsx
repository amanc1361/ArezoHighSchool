import type { ReactNode } from "react";
export function PlanningCell({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <td>
      <span className="planning-cell-label" aria-hidden>
        {label}
      </span>
      <div className="planning-cell-value">{children}</div>
    </td>
  );
}
