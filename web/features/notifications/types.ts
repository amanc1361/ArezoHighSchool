export type Config = {
  requiresApproval?: boolean;
  attendanceStatuses: string[];
  enabled: boolean;
  channels: string[];
  audiences: string[];
  title: string;
  body: string;
  sms: string;
  delayMinutes: number;
  quietStart: number;
  quietEnd: number;
  weekdays: number[];
  expireHours: number;
  maxAttempts: number;
};
export type Rule = {
  kind: string;
  title: string;
  category: string;
  scope: string;
  revision: number;
  config: Config;
};
export type Delivery = {
  sourceUrl: string;
  recipient: string;
  subject: string;
  id: string;
  kind: string;
  eventTitle: string;
  channel: string;
  state: string;
  title: string;
  body: string;
  audience: string;
  dueAt: string;
  updatedAt: string;
  attempts: number;
  read: boolean;
  detail: string;
  providerId: string;
};
export type Page = { items: Delivery[]; total: number; page: number };
export const states: Record<string, string> = {
  awaiting_approval: "در انتظار تأیید ارسال",
  pending: "در صف",
  sending: "در حال ارسال",
  available: "در صندوق مخاطب",
  accepted: "پذیرفته‌شده توسط سرویس",
  simulated: "شبیه‌سازی‌شده",
  blocked: "نیازمند تنظیمات",
  failed: "ناموفق",
  uncertain: "نتیجهٔ نامشخص",
  cancelled: "لغوشده",
};
export const audiences: Record<string, string> = {
  owner: "مسئول کار",
  helper: "همکار",
  student: "هنرجو",
  guardian: "ولی مجاز",
  teacher: "دبیر تخصیص‌یافته",
  admin: "مدیر مرکز",
};
export function date(v: string) {
  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Tehran",
  }).format(new Date(v));
}
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...options });
  if (!r.ok) {
    const v = await r.json().catch(() => ({}));
    throw Object.assign(
      new Error(v.message || "دریافت اطلاعات ممکن نشد؛ دوباره تلاش کنید."),
      { status: r.status },
    );
  }
  return r.status === 204 ? (undefined as T) : r.json();
}
export function json(method: string, body: unknown) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
