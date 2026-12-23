import Link from "next/link";
import { notFound } from "next/navigation";
import type { SiteContent } from "./content";
import { SchoolContent } from "./SchoolContent";
import { schoolSubjects, type Brand } from "./brands";

export function BrandPage({brand,path,content,subject}:{brand:Brand;path:string[];content:SiteContent;subject?:string}) {
  const [section]=path;
  const school=brand.key==="arezo",root=brand.root,login="/login/"+brand.center;
  if(path.length>2)notFound();
  if(section!=="programs")return <div className="brand-document-content"><SchoolContent path={path} content={content} brand={brand}/></div>;
  if(path.length===2)notFound();
  if(section==="programs"){
    const titles=school?[...new Set([...schoolSubjects.map((s)=>s.title),...content.programs.filter((p)=>!schoolSubjects.some((s)=>p.title.includes(s.title)||s.title.includes(p.title))).map((p)=>p.title)])]:content.programs.map((p)=>p.title);
    const selected=titles.includes(subject||"")?subject:undefined;
    return <article className="brand-document"><h1>{brand.programs}</h1>
      <nav aria-label={brand.programs}><Link href={root+"/programs"} aria-current={!selected?"page":undefined}>همه</Link>{titles.map((title)=><Link key={title} href={root+"/programs?subject="+encodeURIComponent(title)} aria-current={selected===title?"page":undefined}>{title}</Link>)}</nav>
      <div className="brand-course-list">{titles.filter((title)=>!selected||title===selected).map((title)=>{
        const program=content.programs.find((p)=>p.title.includes(title)||title.includes(p.title));
        return <article key={title}><h2>{title}</h2>{program&&<p>{program.description}</p>}<Link className="brand-document-action" href={root+"/admission?subject="+encodeURIComponent(title)}>راهنمای ثبت‌نام {title}</Link></article>
      })}</div>
    </article>;
  }
  notFound();
}
