import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import type { components } from "./schema";

export type Center = components["schemas"]["Center"];
type Workspace = components["schemas"]["Workspace"];

function origin() {
  const value = process.env.API_ORIGIN;
  if (!value) throw new Error("API_ORIGIN is required");
  return value;
}
export const listCenters = cache(async (): Promise<Center[]> => {
  const result = await fetch(new URL("/api/centers", origin()), {
    cache: "no-store",
  });
  if (!result.ok) throw new Error("Centers unavailable");
  return result.json();
});
export const currentWorkspace = cache(async (
  center: string,
): Promise<Workspace | null> => {
  const session = (await cookies()).get("arezo_session");
  if (!session) return null;
  const path = "/api/centers/" + encodeURIComponent(center) + "/workspace";
  const result = await fetch(new URL(path, origin()), {
    headers: { Cookie: "arezo_session=" + encodeURIComponent(session.value) },
    cache: "no-store",
  });
  if ([401, 403].includes(result.status)) return null;
  if (!result.ok) throw new Error("Workspace unavailable");
  return result.json();
});

export async function membershipDirectory(
  center: string,
  query?: { q?: string; page?: string; user?: string },
): Promise<components["schemas"]["Directory"] | null> {
  const session = (await cookies()).get("arezo_session");
  if (!session) return null;
  const path =
    "/api/centers/" +
    encodeURIComponent(center) +
    "/members?" +
    new URLSearchParams(query);
  const result = await fetch(new URL(path, origin()), {
    headers: { Cookie: "arezo_session=" + encodeURIComponent(session.value) },
    cache: "no-store",
  });
  if ([401, 403].includes(result.status)) return null;
  if (!result.ok) throw new Error("Member directory unavailable");
  return result.json();
}

export async function groupPolicy(
  center: string,
): Promise<components["schemas"]["Policy"] | null> {
  const session = (await cookies()).get("arezo_session");
  if (!session) return null;
  const result = await fetch(
    new URL(
      "/api/centers/" + encodeURIComponent(center) + "/group-policy",
      origin(),
    ),
    {
      headers: { Cookie: "arezo_session=" + encodeURIComponent(session.value) },
      cache: "no-store",
    },
  );
  if ([401, 403].includes(result.status)) return null;
  if (!result.ok) throw new Error("Group policy unavailable");
  return result.json();
}

export async function candidateDirectory(center: string) {
  const first = await membershipDirectory(center, { page: "1" });
  if (!first) return null;
  for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
    const next = await membershipDirectory(center, { page: String(page) });
    if (!next) return null;
    first.members.push(...next.members);
  }
  return first;
}
