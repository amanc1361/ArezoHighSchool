import Link from "next/link";
import { type Brand } from "./brands";
import "./brand-masthead.css";

export function BrandMasthead({
  brand, identity, actionHref, actionLabel = "ورود", className = "",
}: {
  brand: Brand;
  identity: string;
  actionHref: string;
  actionLabel?: string;
  className?: string;
}) {
  return <header className={`brand-masthead brand-masthead-${brand.key} ${className}`}>
    <div className="brand-masthead-inner">
      <Link href={brand.root} className="brand-masthead-art" aria-label={"صفحهٔ اصلی " + brand.title}>
        <img src={identity} alt={brand.title} width={brand.key === "arezo" ? 690 : 884} height="102" fetchPriority="high" />
      </Link>
      <Link className="brand-login" href={actionHref}>{actionLabel}</Link>
    </div>
  </header>;
}
