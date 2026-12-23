import Link from "next/link";
import { notFound } from "next/navigation";
import { listCenters } from "../../../../features/identity/server";
import { LoginForm } from "../../../../features/identity/LoginForm";
import { PhoneFlow } from "../../../../features/identity/PhoneFlow";
import { brands, brandAssets } from "../../../../features/public-site/brands";
import { siteDocument } from "../../../../features/public-site/server";
import "./auth.css";

const modes = {
  login: "ورود به حساب",
  register: "ساخت حساب",
  reset: "بازیابی رمز عبور",
  activate: "فعال‌سازی حساب",
} as const;

export async function generateMetadata({params}:{params:Promise<{center:string}>}) {
  const {center} = await params;
  const brand = center === "academy" ? brands.mahour : brands.arezo;
  return {title:"ورود | " + brand.title, icons:{icon:brandAssets + brand.key + "-symbol.svg"}};
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const { center } = await params;
  const brand = center === "school" ? brands.arezo : center === "academy" ? brands.mahour : null;
  const [centers, document] = await Promise.all([
    listCenters(),
    brand ? siteDocument(false, center) : Promise.resolve(null),
  ]);
  const selected = centers.find((c) => c.slug === center);
  if (!selected) notFound();
  const { mode: requested } = await searchParams;
  const mode =
    requested && Object.hasOwn(modes, requested)
      ? (requested as keyof typeof modes)
      : "login";
  const path = "/login/" + encodeURIComponent(center);
  return (
    <div className="auth-page" data-brand={brand?.key || "arezo"}>
      <header className="auth-brand-header">
        <Link href={brand?.root || "/"} aria-label={"بازگشت به سایت " + (brand?.title || selected.title)}>
          <img src={document?.content.branding.identity || brandAssets + "arezo-header.svg"} alt={brand?.title || selected.title} width="884" height="102" fetchPriority="high" />
        </Link>
      </header>
    <section className="auth-layout">
      <div className="auth-content">
        <div className="auth-inner">
          <div className="auth-context">
            <span>{brand?.title || selected.title}</span>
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
          src={brandAssets + (brand?.key || "arezo") + "-symbol.svg"}
          alt={brand?.title || selected.title}
          width="280"
          height="300"
        />
      </figure>
    </section>
    </div>
  );
}
