import "server-only";
import { cache } from "react";
import { cookies, draftMode } from "next/headers";
import type { SiteDocument } from "./content";
export const siteDocument = cache(
  async (draft = false): Promise<SiteDocument> => {
    draft = draft || (await cookies()).get("arezo_preview")?.value==="1";
    const origin = process.env.API_ORIGIN;
    if (!origin) throw Error("API_ORIGIN is required");
    const headers: Record<string, string> = {};
    if (draft) {
      const token = (await cookies()).get("arezo_session");
      if (token)
        headers.Cookie = "arezo_session=" + encodeURIComponent(token.value);
    }
    const response = await fetch(
      new URL(draft ? "/api/site/draft" : "/api/site", origin),
      { cache: "no-store", headers },
    );
    if (!response.ok) throw Error("Site content unavailable");
    return response.json();
  },
);
