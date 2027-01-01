"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "./schema";
export function RoleForm({
  center,
  permissions,
}: {
  center: string;
  permissions: components["schemas"]["Permission"][];
}) {
  const [message, M] = useState(""),
    [busy, B] = useState(false);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    B(true);
    try {
      const r = await fetch(
        "/api/centers/" + encodeURIComponent(center) + "/roles",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: f.get("title"),
            grants: f.getAll("grant"),
          }),
        },
      );
      if (!r.ok) {
        M((await r.json()).message);
        return;
      }
      router.push(
        "/workspace/" + encodeURIComponent(center) + "/members?create=1",
      );
      router.refresh();
    } catch {
      M("ذخیره انجام نشد. دوباره تلاش کنید.");
    } finally {
      B(false);
    }
  }
  return (
    <form className="card stack" onSubmit={submit}>
      <label>
        عنوان نقش
        <input
          name="title"
          required
          maxLength={80}
          placeholder="مثلاً مسئول آموزش"
        />
      </label>
      <p>
        این نقش در همین مرکز قابل واگذاری است. اختیارهای انتخابی برای همهٔ اعضای
        دارای این نقش اعمال می‌شوند.
      </p>
      {[...new Set(permissions.map((p) => p.category))].map((category) => (
        <fieldset className="permission-category" key={category}>
          <legend>{category}</legend>
          <div className="permission-grid">
            {permissions
              .filter((p) => p.category === category && p.scope !== "system")
              .map((p) => (
                <label className="permission-option" key={p.code}>
                  <input type="checkbox" name="grant" value={p.code} />
                  <span>
                    <strong>{p.title}</strong>
                    <small>
                      {p.scope === "assigned"
                        ? "محدود به رکوردهای مرتبط"
                        : "در محدودهٔ این مرکز"}
                    </small>
                  </span>
                </label>
              ))}
          </div>
        </fieldset>
      ))}
      <button disabled={busy}>ثبت نقش و ادامه به تعریف کاربر</button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
