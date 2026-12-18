import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { siteDocument } from "../../features/public-site/server";
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get("exit") === "1") {
    (await cookies()).delete("arezo_preview");
    return new NextResponse(null,{status:303,headers:{Location:"/arezo"}});
  }
  try {
    await siteDocument(true);
  } catch {
    return new Response("دسترسی پیش‌نمایش ندارید.", { status: 403 });
  }
  (await cookies()).set("arezo_preview","1",{httpOnly:true,sameSite:"strict",secure:new URL(request.url).protocol==="https:",path:"/",maxAge:1800});
  return new NextResponse(null,{status:303,headers:{Location:"/arezo"}});
}
