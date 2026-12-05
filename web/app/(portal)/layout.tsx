import "./styles.css";
import Link from "next/link";
export const metadata = { title: "مراکز آموزش هنر آرزو" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body>
        <header>
          <Link href="/" aria-label="صفحهٔ اصلی هنرستان">
            <img src="/assets/logo.webp" alt="آرزو" />
          </Link>
          <strong>مراکز آموزش هنر آرزو</strong>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
