import { draftMode } from "next/headers";
import { NextResponse } from "next/server";
import { siteDocument } from "../../features/public-site/server";
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get("exit") === "1") {
    (await draftMode()).disable();
    return NextResponse.redirect(new URL("/", url));
  }
  try {
    await siteDocument(true);
  } catch {
    return new Response("دسترسی پیش‌نمایش ندارید.", { status: 403 });
  }
  (await draftMode()).enable();
  return NextResponse.redirect(new URL("/", url));
}
