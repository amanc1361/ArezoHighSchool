import "server-only";
import { cookies } from "next/headers";
async function get<T>(
  center: string,
  section: string,
  path: string,
): Promise<T | null> {
  const token = (await cookies()).get("arezo_session");
  if (!token) return null;
  const origin = process.env.API_ORIGIN;
  if (!origin) throw Error("API_ORIGIN is required");
  const r = await fetch(
    new URL(
      "/api/centers/" + encodeURIComponent(center) + section + path,
      origin,
    ),
    {
      cache: "no-store",
      headers: { Cookie: "arezo_session=" + encodeURIComponent(token.value) },
    },
  );
  if ([401, 403, 404].includes(r.status)) return null;
  if (!r.ok) throw Error("Family API unavailable");
  return r.json();
}
export function guardianData<T>(center: string, path = "") {
  return get<T>(center, "/guardians", path);
}
export function familyData<T>(center: string, path = "") {
  return get<T>(center, "/family/children", path);
}
