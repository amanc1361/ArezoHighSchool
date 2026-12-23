import { ContentProvider } from "../../../features/public-site/ContentProvider";
import { PublicFrame } from "../../../features/public-site/PublicFrame";
import { notFound, redirect } from "next/navigation";
import { BrandHome } from "../../../features/public-site/BrandHome";
import { SchoolContent } from "../../../features/public-site/SchoolContent";
import { BrandPage } from "../../../features/public-site/BrandPage";
import { brands } from "../../../features/public-site/brands";
import { publicSiteDocument } from "../../../features/public-site/server";

type Query=Record<string,string|string[]|undefined>;
const legacySections=new Set(["about","programs","gallery","news","admission","contact","art","program","event"]);
export default async function PublicPage({params,searchParams}:{params:Promise<{path?:string[]}>;searchParams:Promise<Query>}) {
  const parts=(await params).path||[];
  const brand=parts[0]==="arezo"?brands.arezo:parts[0]==="mahour"?brands.mahour:null;
  if(!brand){
    if(!legacySections.has(parts[0]))notFound();
    const query=new URLSearchParams();
    for(const [key,value] of Object.entries(await searchParams)){
      if(Array.isArray(value))for(const item of value)query.append(key,item);
      else if(value!==undefined)query.set(key,value);
    }
    redirect("/arezo/"+parts.map(encodeURIComponent).join("/")+(query.size?"?"+query:""));
  }
  const {document:{content},preview}=await publicSiteDocument(brand.center);
  const subject=(await searchParams).subject;
  const page=parts.length===1?(brand.key==="mahour"?<BrandHome brand={brand} content={content}/>:<SchoolContent path={[]} content={content}/>):<BrandPage brand={brand} path={parts.slice(1)} content={content} subject={typeof subject==="string"?subject:undefined}/>;
  return <ContentProvider content={content}>{preview&&<div className="preview-notice">پیش‌نمایش پیش‌نویس {brand.title} <a href={"/site-preview?exit=1&center="+brand.center}>پایان پیش‌نمایش</a></div>}<PublicFrame>{page}</PublicFrame></ContentProvider>;
}
export async function generateMetadata({params}:{params:Promise<{path?:string[]}>}) {
  const path=(await params).path||[];
  const brand=path[0]==="arezo"?brands.arezo:path[0]==="mahour"?brands.mahour:null;
  if(brand){
    const labels:Record<string,string>={about:"دربارهٔ ما",programs:brand.programs,admission:"ثبت‌نام",contact:"تماس با ما",gallery:"نگارخانه",news:"رویدادها"};
    const {document:{content}}=await publicSiteDocument(brand.center);
    const title=(labels[path[1]]?labels[path[1]]+" | ":"")+brand.title;
    return {title,description:brand.title,icons:{icon:content.branding.logo},openGraph:{title,description:brand.title}};
  }
  return {title:"هنرستان آرزو و آموزشگاه ماهور",description:"مجموعهٔ آموزشی خود را انتخاب کنید: هنرستان آرزو یا آموزشگاه ماهور",openGraph:{title:"هنرستان آرزو و آموزشگاه ماهور",description:"هنر را با ما آغاز کنید"}};
}
