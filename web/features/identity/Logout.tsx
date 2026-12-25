"use client";
import { type ReactNode, useState } from "react";
export function Logout({ icon }: { icon?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  async function logout() {
    try {
      const response = await fetch("/api/session", { method: "DELETE" });
      if (response.ok) {
        window.location.replace("/");
        return;
      }
    } catch {}
    setFailed(true);
  }
  return (
    <div>
      <button onClick={logout}>{icon}خروج از حساب</button>
      {failed && <p role="alert">خروج ثبت نشد. دوباره تلاش کنید.</p>}
    </div>
  );
}
