import "server-only";
import { siteDocument } from "../public-site/server";
import type { PrintBrand } from "./PrintBrand";
export async function printBrand(center:string,title:string):Promise<PrintBrand>{
 const fallback=center==="academy"?{title:"آموزشگاه ماهور",logo:"/assets/brands/mahour-footer.svg"}:center==="school"?{title,logo:"/assets/brands/arezo-footer-desktop.svg"}:{title,logo:""};
 if(!["school","academy"].includes(center))return fallback;
 try{const {content}=await siteDocument(false,center);return {title:content.texts.copy39.value||fallback.title,logo:content.branding.logo||fallback.logo}}catch{return fallback}
}
