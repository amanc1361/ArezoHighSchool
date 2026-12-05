import Link from "next/link";
import { notFound } from "next/navigation";
import { listCenters } from "../../../../features/identity/server";
import { LoginForm } from "../../../../features/identity/LoginForm";
import { PhoneFlow } from "../../../../features/identity/PhoneFlow";
import "./auth.css";

const modes = {
  login: "ورود به حساب",
  register: "ساخت حساب",
  reset: "بازیابی رمز عبور",
  activate: "فعال‌سازی حساب",
} as const;

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const { center } = await params;
  const selected = (await listCenters()).find((c) => c.slug === center);
  if (!selected) notFound();
  const { mode: requested } = await searchParams;
  const mode =
    requested && Object.hasOwn(modes, requested)
      ? (requested as keyof typeof modes)
      : "login";
  const path = "/login/" + encodeURIComponent(center);
  return (
    <section className="auth-layout">
      <div className="auth-content">
        <div className="auth-inner">
          <div className="auth-context">
            <span>{selected.title}</span>
            <Link href="/login">تغییر مرکز</Link>
          </div>
          <h1>{modes[mode]}</h1>
          {mode === "login" || mode === "register" ? (
            <nav className="auth-tabs" aria-label="روش دسترسی">
              <Link
                aria-current={mode === "login" ? "page" : undefined}
                href={path}
              >
                ورود
              </Link>
              <Link
                aria-current={mode === "register" ? "page" : undefined}
                href={path + "?mode=register"}
              >
                ثبت‌نام با موبایل
              </Link>
            </nav>
          ) : (
            <p className="auth-hint">
              {mode === "activate"
                ? "شماره‌ای را وارد کنید که مدیر برای حساب شما ثبت کرده است."
                : "کد بازیابی به شمارهٔ تأییدشدهٔ حساب شما ارسال می‌شود."}
            </p>
          )}
          {mode === "login" ? (
            <LoginForm center={center} />
          ) : (
            <PhoneFlow key={center + mode} purpose={mode} center={center} />
          )}
          <nav aria-label="راهنمای ورود" className="auth-links">
            {mode === "login" ? (
              <>
                <Link href={path + "?mode=reset"}>رمز را فراموش کرده‌ام</Link>
                <Link href={path + "?mode=activate"}>
                  فعال‌سازی حساب دعوت‌شده
                </Link>
              </>
            ) : (
              <Link href={path}>بازگشت به ورود</Link>
            )}
          </nav>
        </div>
      </div>
      <figure className="auth-art">
        <img
          src="/assets/art.webp"
          alt="خانه‌های پلکانی و کوهستان بنفش در نور ماه"
        />
        <figcaption>
          <strong>روستای زیر ماه</strong>
          <span>نقاشی · رنگ‌روغن دیجیتال</span>
        </figcaption>
      </figure>
    </section>
  );
}
