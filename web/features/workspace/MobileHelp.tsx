import type { ReactNode } from "react";

/**
 * Long help copy, mobile v2 style: desktop keeps the full text exactly as
 * before; on mobile only the short line (which must carry any
 * safety-critical warning) is visible and the full text sits behind a
 * «توضیح بیشتر» disclosure. Styling lives in mobile-v2.css (.m2-help-*).
 */
export function MobileHelp({
  short,
  children,
}: {
  short: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <p className="m2-help-short">{short}</p>
      <div className="m2-help-full">{children}</div>
      <details className="m2-help-details">
        <summary>توضیح بیشتر</summary>
        <div>{children}</div>
      </details>
    </>
  );
}
