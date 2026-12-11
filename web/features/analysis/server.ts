import "server-only";
import { cookies } from "next/headers";
export async function analysisData<T>(center: string, suffix = ""): Promise<{ data?: T; error?: string }> {
 const token = (await cookies()).get("arezo_session");
 if (!token) return { error: "برای مشاهدهٔ تحلیل وارد مرکز شوید." };
 const origin = process.env.API_ORIGIN;
 if (!origin) throw Error("API_ORIGIN is required");
 const r = await fetch(new URL(`/api/centers/${encodeURIComponent(center)}/exam-analysis${suffix}`, origin), { cache: "no-store", headers: { Cookie: "arezo_session=" + encodeURIComponent(token.value) } });
 if (r.status === 403 || r.status === 401) return { error: "اختیار «تحلیل کیفیت سؤال» برای مشاهدهٔ این گزارش لازم است." };
 if (r.status === 404) return { error: "آزمون منتشرشده در دسترس نیست." };
 if (r.status === 422) {
  const problem = await r.json().catch(() => null);
  return { error: typeof problem?.message === "string" ? problem.message : "نسخهٔ کلید و محدودهٔ پشتیبانی تحلیل را بررسی کنید." };
 }
 if (!r.ok) return { error: "دریافت تحلیل انجام نشد. کمی بعد دوباره صفحه را باز کنید." };
 return { data: await r.json() as T };
}
