import { cookies } from "next/headers";
import { revalidateTag } from "next/cache";

/**
 * Cache invalidation for the published site document (see
 * features/public-site/server.ts). Called by the site editor right after a
 * successful publish. The session is verified against the Go API (the draft
 * endpoint requires an authenticated, permitted user) before anything is
 * revalidated, so this cannot be used to bust the cache anonymously.
 * Only public content is cached; no personal data is involved.
 */
export async function POST(request: Request) {
  const { center } = (await request.json().catch(() => ({}))) as {
    center?: string;
  };
  if (center !== "school" && center !== "academy") {
    return Response.json({ ok: false }, { status: 400 });
  }
  const session = (await cookies()).get("arezo_session");
  const origin = process.env.API_ORIGIN;
  if (!session || !origin) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const check = await fetch(
    new URL("/api/sites/" + center + "/draft", origin),
    {
      cache: "no-store",
      headers: {
        Cookie: "arezo_session=" + encodeURIComponent(session.value),
      },
    },
  ).catch(() => null);
  if (!check?.ok) {
    return Response.json({ ok: false }, { status: 403 });
  }
  revalidateTag("site-" + center, { expire: 0 });
  return Response.json({ ok: true });
}
