import Link from "next/link";
import { notFound } from "next/navigation";
import type { SiteContent } from "./content";
import { SchoolContent } from "./SchoolContent";
import { academySubjects, academyPracticalSubjects, schoolSubjects, type Brand } from "./brands";

export function BrandPage({brand,path,content,subject}:{brand:Brand;path:string[];content:SiteContent;subject?:string}) {
  const [section]=path;
  const school=brand.key==="arezo",root=brand.root,login="/login/"+brand.center;
  if(path.length>2)notFound();
  if(school&&section!=="programs")return <div className="brand-document"><SchoolContent path={path} content={content}/></div>;
  if(path.length===2)notFound();
  if(section==="programs"){
    const titles=school?[...new Set([...schoolSubjects.map((s)=>s.title),...content.programs.filter((p)=>!schoolSubjects.some((s)=>p.title.includes(s.title)||s.title.includes(p.title))).map((p)=>p.title)])]:[...academySubjects,...academyPracticalSubjects];
    const selected=titles.includes(subject||"")?subject:undefined;
    return <article className="brand-document"><h1>{brand.programs}</h1>
      <nav aria-label={brand.programs}><Link href={root+"/programs"} aria-current={!selected?"page":undefined}>همه</Link>{titles.map((title)=><Link key={title} href={root+"/programs?subject="+encodeURIComponent(title)} aria-current={selected===title?"page":undefined}>{title}</Link>)}</nav>
      <div className="brand-course-list">{titles.filter((title)=>!selected||title===selected).map((title)=>{
        const program=school?content.programs.find((p)=>p.title.includes(title)||title.includes(p.title)):undefined;
        return <article key={title}><h2>{title}</h2>{program&&<p>{program.description}</p>}<Link className="brand-document-action" href={root+"/admission?subject="+encodeURIComponent(title)}>راهنمای ثبت‌نام {title}</Link></article>
      })}</div>
    </article>;
  }
  if(section==="about")return <article className="brand-document"><h1>دربارهٔ {brand.title}</h1>{school?<p>{content.texts.copy72.value}</p>:<p>دوره‌های کنکور، تیزهوشان و تقویتی در رشته‌های تجربی، ریاضی، انسانی، هنر، زبان و فنی حرفه‌ای؛ همراه با کلاس‌های آزمون عملی کنکور هنر.</p>}<Link className="brand-document-action" href={root+"/programs"}>{brand.programs}</Link></article>;
  if(section==="admission")return <article className="brand-document"><h1>ثبت‌نام در {brand.title}</h1>{subject&&<p>رشته یا دورهٔ انتخابی: {subject}</p>}<p>برای مشاهدهٔ امکانات ثبت‌نام و پیگیری آموزشی، وارد سامانهٔ {brand.title} شوید.</p><Link className="brand-document-action" href={login}>ورود به سامانهٔ {brand.title}</Link><nav><Link href={root+"/programs"}>بررسی رشته‌ها و دوره‌ها</Link><Link href={root+"/contact"}>تماس با مجموعه</Link></nav></article>;
  if(section==="contact")return <article className="brand-document"><h1>تماس با {brand.title}</h1><p>برای پیگیری امور آموزشی و پیام‌های مربوط به حساب خود، وارد سامانهٔ همین مجموعه شوید.</p><Link className="brand-document-action" href={login}>ورود به سامانهٔ {brand.title}</Link></article>;
  notFound();
}
