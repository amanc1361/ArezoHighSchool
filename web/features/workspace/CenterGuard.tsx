"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { foreignCenterSection } from "./access";

/**
 * Blocks direct URLs to the other center's sections (school-only pages in
 * Mahour and the Mahour courses page in the school), including subpages.
 * The menu already hides them; this makes the page itself inaccessible too.
 */
export function CenterGuard({
  center,
  children,
}: {
  center: string;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const foreign = foreignCenterSection(center, pathname);
  if (!foreign) return <>{children}</>;
  const root = "/workspace/" + encodeURIComponent(center);
  return (
    <section className="card stack" role="alert">
      <h1>
        {foreign === "school"
          ? "این بخش مخصوص هنرستان آرزو است"
          : "این بخش مخصوص آموزشگاه ماهور است"}
      </h1>
      <p>
        {foreign === "school"
          ? "در آموزشگاه ماهور، دوره‌ها و ثبت‌نام کارآموزان از بخش «دوره‌ها و ثبت‌نام ماهور» مدیریت می‌شود."
          : "برای مدیریت دوره‌های ماهور ابتدا مرکز آموزشگاه ماهور را انتخاب کنید."}
      </p>
      <p>
        <Link className="button" href={root}>
          بازگشت به پیشخوان {center === "academy" ? "ماهور" : "آرزو"}
        </Link>{" "}
        <Link href="/login">انتخاب مرکز دیگر</Link>
      </p>
    </section>
  );
}
