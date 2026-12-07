import "server-only";
import { cookies } from "next/headers";
export async function educationData<T>(
  center: string,
  suffix: string,
): Promise<T | null> {
  const token = (await cookies()).get("arezo_session");
  if (!token) return null;
  const origin = process.env.API_ORIGIN;
  if (!origin) throw Error("API_ORIGIN is required");
  const response = await fetch(
    new URL(
      "/api/centers/" + encodeURIComponent(center) + "/education" + suffix,
      origin,
    ),
    {
      cache: "no-store",
      headers: { Cookie: "arezo_session=" + encodeURIComponent(token.value) },
    },
  );
  if ([401, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw Error("Education API unavailable");
  return response.json();
}
