import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import type { SiteDocument } from "./content";
export const siteDocument = cache(
  async (draft = false, center = "school"): Promise<SiteDocument> => {
    if(!["school","academy"].includes(center))throw Error("Unknown public center");
    const origin = process.env.API_ORIGIN;
    if (!origin) throw Error("API_ORIGIN is required");
    const headers: Record<string, string> = {};
    if (draft) {
      const token = (await cookies()).get("arezo_session");
      if (token)
        headers.Cookie = "arezo_session=" + encodeURIComponent(token.value);
    }
    // The published document is public content (no session involved), so it
    // is cached on the server and revalidated on publish (see
    // app/api-cache/site/route.ts) with a 60s safety TTL. Drafts carry the
    // session cookie and are never cached.
    const response = await fetch(
      new URL("/api/sites/"+encodeURIComponent(center)+(draft?"/draft":""),origin),
      draft
        ? { cache: "no-store", headers }
        : { next: { revalidate: 60, tags: ["site-" + center] }, headers },
    );
    if (!response.ok) throw Object.assign(Error("Site content unavailable"),{status:response.status});
    return response.json();
  },
);

export const publicSiteDocument=cache(async(center:string)=>{
 const cookie=(await cookies()).get("arezo_preview")?.value;
 if(cookie===center||(center==="school"&&cookie==="1")){
  try{return {document:await siteDocument(true,center),preview:true}}catch(error){
   if(![401,403].includes((error as {status?:number}).status||0))throw error;
  }
 }
 return {document:await siteDocument(false,center),preview:false};
});
