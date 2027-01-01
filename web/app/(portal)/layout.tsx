import "./styles.css";
import { vazir } from "../../lib/font";
import Image from "next/image";
import Link from "next/link";
export const metadata = {
  title: "مراکز آموزش هنر آرزو",
  description: "سامانهٔ آموزشی هنرستان و آموزشگاه آرزو؛ برنامهٔ درسی، کلاس‌ها و آزمون‌ها",
  icons: { icon: "/assets/logo.webp", apple: "/assets/icon-192.png" },
  manifest: "/manifest.webmanifest",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={vazir.variable}>
      <body>
        <a className="skip-link" href="#portal-main">رفتن به محتوای اصلی</a>
        <header>
          <Link href="/" aria-label="صفحهٔ اصلی هنرستان">
            <Image src="/assets/logo.webp" alt="آرزو" width={80} height={40} sizes="40px" priority />
          </Link>
          <strong>مراکز آموزش هنر آرزو</strong>
        </header>
        <main id="portal-main" tabIndex={-1}>{children}</main>
      </body>
    </html>
  );
}
