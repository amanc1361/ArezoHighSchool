import type { ReactNode } from "react";
import "./list-panel.css";
export function ListPanel({ children }: { children: ReactNode }) {
  return <div className="ui-list-panel">{children}</div>;
}
