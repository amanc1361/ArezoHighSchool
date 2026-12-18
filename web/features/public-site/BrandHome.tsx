import Link from "next/link";
import { academySubjects, brandAssets, schoolSubjects, type Brand } from "./brands";
export function BrandQuickLinks({brand,className=""}:{brand:Brand;className?:string}) {
  return <nav className={"brand-quick-links "+className} aria-label={"دسترسی‌های پرکاربرد "+brand.title}>
    <Link href={brand.root+"/admission"}>ثبت‌نام</Link><Link href={brand.root+"/contact"}>تماس با ما</Link><Link href={"/login/"+brand.center}>ورود به سامانه</Link>
  </nav>;
}
export function BrandHome({brand}:{brand:Brand}) {
  return <div className={"brand-home brand-home-"+brand.key}>
    <h1 className="brand-sr-only">{brand.title}</h1>
    <section className="brand-banner" aria-label={"بخش معرفی "+brand.title}/>
    {brand.key==="arezo"?<>
      <BrandQuickLinks brand={brand} className="brand-mobile-quick"/>
      <nav className="brand-school-subjects" aria-label="رشته‌های هنرستان">
        {schoolSubjects.map((subject,index)=><Link key={subject.key+index} href={brand.root+"/programs?subject="+encodeURIComponent(subject.title)} aria-label={subject.title}><img src={brandAssets+"course-"+subject.key+".svg"} alt={subject.title} width="75" height="75"/></Link>)}
      </nav>
    </>:<nav className="brand-academy-subjects" aria-label="دوره‌های آموزشگاه">
      <img src={brandAssets+"mahour-courses.svg"} alt="کنکور، تیزهوشان، تقویتی؛ تجربی، ریاضی، انسانی، هنر، زبان، فنی حرفه‌ای" width="445" height="74"/>
      <div className="brand-course-hitboxes">{academySubjects.map((subject,index)=><Link key={subject} style={{flex:[68,72,69,48,54,134][index]}} href={brand.root+"/programs?subject="+encodeURIComponent(subject)} aria-label={"دوره‌های "+subject}><span className="brand-sr-only">{subject}</span></Link>)}</div>
    </nav>}
  </div>;
}
