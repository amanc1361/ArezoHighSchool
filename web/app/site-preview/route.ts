import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { siteDocument } from "../../features/public-site/server";
export async function GET(request: Request) {
  const url = new URL(request.url);
  const center=url.searchParams.get("center")==="academy"?"academy":"school";
  const destination=center==="academy"?"/mahour":"/arezo";
  if (url.searchParams.get("exit") === "1") {
    (await cookies()).delete("arezo_preview");
    return new NextResponse(null,{status:303,headers:{Location:destination}});
  }
  try {
    await siteDocument(true,center);
  } catch {
    return new Response("دسترسی پیش‌نمایش ندارید.", { status: 403 });
  }
  (await cookies()).set("arezo_preview",center,{httpOnly:true,sameSite:"strict",secure:new URL(request.url).protocol==="https:",path:"/",maxAge:1800});
  return new NextResponse(null,{status:303,headers:{Location:destination}});
}
