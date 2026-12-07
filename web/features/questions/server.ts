import "server-only";
import { cookies } from "next/headers";
import type { components } from "../identity/schema";
export async function questionData<T>(
  center: string,
  suffix: string,
): Promise<T | null> {
  const token = (await cookies()).get("arezo_session");
  if (!token) return null;
  const origin = process.env.API_ORIGIN;
  if (!origin) throw Error("API_ORIGIN is required");
  const r = await fetch(
    new URL(
      "/api/centers/" + encodeURIComponent(center) + "/questions" + suffix,
      origin,
    ),
    {
      cache: "no-store",
      headers: { Cookie: "arezo_session=" + encodeURIComponent(token.value) },
    },
  );
  if ([401, 403, 404].includes(r.status)) return null;
  if (!r.ok) throw Error("Question API unavailable");
  return r.json();
}
export type QuestionVersion = components["schemas"]["QuestionVersion"];
export type QuestionContent = components["schemas"]["QuestionContent"];
export type QuestionPage = components["schemas"]["QuestionPage"];
