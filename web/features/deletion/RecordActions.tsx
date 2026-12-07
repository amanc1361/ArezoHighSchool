import type { ReactNode } from "react";

// One action slot for tables, cards and record headers. Portalled dialogs are
// rendered outside this group and cannot affect its size or alignment.
export function RecordActions({ children }: { children: ReactNode }) {
  return (
    <span className="record-actions" role="group" aria-label="عملیات رکورد">
      {children}
    </span>
  );
}
