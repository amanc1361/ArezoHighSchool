"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/* Error boundary inside the workspace shell: the top bar and the fixed
   mobile bottom navigation stay visible, with a way back and a retry. */
export default function WorkspaceError({ reset }: { reset: () => void }) {
  const pathname = usePathname() || "";
  const center = pathname.split("/")[2] || "school";
  return (
    <section className="workspace-error-card" role="alert">
      <h1>دریافت اطلاعات ممکن نشد</h1>
      <p>اتصال را بررسی کنید و دوباره تلاش کنید. اگر این بخش تازه حذف شده باشد، از فهرست بخش‌ها دوباره وارد شوید.</p>
      <div className="workspace-error-actions">
        <button type="button" onClick={reset}>تلاش دوباره</button>
        <Link href={"/workspace/" + center}>بازگشت به امروز</Link>
      </div>
    </section>
  );
}
