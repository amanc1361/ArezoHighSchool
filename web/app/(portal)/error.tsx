"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="card">
      <h1>دریافت اطلاعات ممکن نشد</h1>
      <p>اتصال را بررسی کنید و دوباره تلاش کنید.</p>
      <button onClick={reset}>تلاش دوباره</button>
    </section>
  );
}
