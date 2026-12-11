"use client";
import Link from "next/link";
import { Logout } from "../identity/Logout";

export function MobileAccount() {
  return (
    <details className="workspace-mobile-account" name="workspace-mobile-menu"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}>
      <summary>حساب</summary>
      <div>
        <Link href="/login">انتخاب مرکز دیگر</Link>
        <Link href="/">بازگشت به سایت</Link>
        <Logout />
      </div>
    </details>
  );
}
