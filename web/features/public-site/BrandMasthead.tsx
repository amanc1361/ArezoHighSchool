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
  const mobileIdentity = identity.replace(/-header\.svg$/, "-header-mobile.svg");
  return <header className={`brand-masthead brand-masthead-${brand.key} ${className}`}>
    <div className="brand-masthead-inner">
      <Link href={brand.root} className="brand-masthead-art" aria-label={"صفحهٔ اصلی " + brand.title}>
        <picture>
          {mobileIdentity !== identity && <source media="(max-width: 750px)" srcSet={mobileIdentity} />}
          <img src={identity} alt={brand.title} width={brand.key === "arezo" ? 690 : 884} height="102" fetchPriority="high" />
        </picture>
      </Link>
      <Link className="brand-login" href={actionHref}>{actionLabel}</Link>
    </div>
  </header>;
}
