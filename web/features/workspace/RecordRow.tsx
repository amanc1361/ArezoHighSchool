import Link from "next/link";
import type { ReactNode } from "react";
import "./record-list.css";

export function RecordRow({ title, href, description, details, status, actions, extra }: {
  title: string; href?: string; description?: ReactNode;
  details?: { label: string; value: ReactNode }[];
  status?: ReactNode; actions?: ReactNode; extra?: ReactNode;
}) {
  return <article className="record-row" aria-label={title}>
    <div className="record-row-identity"><h3>{href ? <Link href={href}>{title}</Link> : title}</h3>{description && <div className="record-row-description">{description}</div>}</div>
    {!!details?.length && <dl className="record-row-details">{details.map((item, index) => <div key={index}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>}
    {status && <div className="record-row-status">{status}</div>}
    {actions && <div className="record-row-actions">{actions}</div>}
    {extra && <div className="record-row-extra">{extra}</div>}
  </article>;
}
export function RecordStatus({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "info" | "attention" }) {
  return <span className="record-status" data-tone={tone}>{children}</span>;
}
export function RecordOpen({ href, children, label }: { href: string; children: ReactNode; label?: string }) {
  return <Link className="record-open" href={href} aria-label={label}>{children}<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg></Link>;
}
