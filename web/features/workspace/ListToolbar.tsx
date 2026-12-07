import type { ReactNode } from "react";
import "./list-panel.css";
export function ListToolbar({
  children,
  actions,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="ui-list-toolbar">
      <div className="ui-list-search">{children}</div>
      {actions && <div className="ui-list-actions">{actions}</div>}
    </div>
  );
}
