import Image from "next/image";
import Link from "next/link";
import type { SiteContent } from "./content";
import { academySubjects, brandAssets, brands, type Brand } from "./brands";
import { HeroSlider, HomeSections } from "./HomeSections";
export function BrandQuickLinks({brand,className=""}:{brand:Brand;className?:string}) {
  return <nav className={"brand-quick-links "+className} aria-label={"دسترسی‌های پرکاربرد "+brand.title}>
    <Link href={brand.root+"/admission"}>ثبت‌نام</Link><Link href={brand.root+"/contact"}>تماس با ما</Link><Link href={"/login/"+brand.center}>ورود به سامانه</Link>
  </nav>;
}
export function BrandHome({brand,content}:{brand:typeof brands.mahour;content:SiteContent}) {
  return <div className={"brand-home brand-home-"+brand.key}>
    <section className="brand-banner brand-academy-hero" aria-labelledby="academy-home-title">
      <div><p>{brand.title}</p><h1 id="academy-home-title">{content.texts.copy3.value}</h1><p>{content.texts.copy4.value}</p><Link href={brand.root+"/programs"}>{content.texts.copy54.value}</Link></div>
      <Image src={content.hero.image||content.works[0]?.image||brandAssets+"mahour-symbol.svg"} alt={content.hero.alt||content.works[0]?.title||brand.title} width={640} height={560} sizes="(max-width: 750px) calc(100vw - 40px), 320px" fetchPriority="high" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test((content.hero.image||content.works[0]?.image||""))} />
    </section>
    <nav className="brand-academy-subjects" aria-label="دوره‌های آموزشگاه">
      {academySubjects.every((subject)=>content.programs.some((p)=>p.title===subject))?<><img src={brandAssets+"mahour-courses.svg"} alt="کنکور، تیزهوشان، تقویتی؛ تجربی، ریاضی، انسانی، هنر، زبان، فنی حرفه‌ای" width="445" height="74"/>
      <div className="brand-course-hitboxes">{academySubjects.map((subject,index)=><Link key={subject} style={{flex:[68,72,69,48,54,134][index]}} href={brand.root+"/programs?subject="+encodeURIComponent(subject)} aria-label={"دوره‌های "+subject}><span className="brand-sr-only">{subject}</span></Link>)}</div>
      </>:<div className="brand-course-text-links">{content.programs.map((program,index)=><Link key={index} href={brand.root+"/program/"+index}>{program.title}</Link>)}</div>}
    </nav>
    <div className="inner section"><HeroSlider content={content} /></div>
    <HomeSections content={content} />
  </div>;
}
