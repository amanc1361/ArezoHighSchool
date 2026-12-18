import Link from "next/link";
import { brandAssets, brands } from "./brands";
export function BrandSelection() {
  return <section className="brand-entry" aria-labelledby="brand-entry-title">
    <h1 id="brand-entry-title"><span className="brand-sr-only">هنر را با ما آغاز کنید</span><img src={brandAssets+"entry-title.svg"} width="370" height="195" alt="" fetchPriority="high" /></h1>
    <nav className="brand-entry-options" aria-label="انتخاب مجموعهٔ آموزشی">
      {Object.values(brands).map((brand)=><Link key={brand.key} href={brand.root} className={"brand-entry-option "+brand.key} aria-label={"ورود به سایت "+brand.title}>
        <span className="brand-entry-tile"><img src={brandAssets+brand.key+"-symbol.svg"} alt="" width={brand.key==="arezo"?140:160} height={brand.key==="arezo"?175:154}/></span>
        <picture className="brand-entry-label"><source media="(max-width: 700px)" srcSet={brandAssets+brand.key+"-entry-label-mobile.svg"}/><img src={brandAssets+brand.key+"-entry-label.svg"} alt={brand.title} width="190.06" height={brand.key==="arezo"?60:65}/></picture>
      </Link>)}
    </nav>
  </section>;
}
