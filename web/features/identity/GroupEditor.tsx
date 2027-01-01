"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { DeleteButton } from "../deletion/DeleteButton";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { components } from "./schema";
import { FeatureDecisions } from "./FeatureDecisions";
type M = components["schemas"];
function toggle(values: string[], value: string) {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
}
function Checks({
  label,
  choices,
  selected,
  change,
}: {
  label: string;
  choices: M["Choice"][];
  selected: string[];
  change: (v: string[]) => void;
}) {
  return (
    <fieldset className="group-checks">
      <legend>{label}</legend>
      <div className="group-checks-grid">
      {choices.map((c) => (
        <label key={c.code}>
          <input
            type="checkbox"
            checked={selected.includes(c.code)}
            onChange={() => change(toggle(selected, c.code))}
          />{" "}
          {c.title}
        </label>
      ))}
      </div>
    </fieldset>
  );
}
export function GroupEditor({
  initial,
  directory,
  center,
}: {
  initial: M["Policy"];
  directory: M["Directory"];
  center: string;
}) {
  const softReload = useSoftReload();
  const router = useRouter();
  const [persisted, setPersisted] = useState(initial.groups.map((g) => g.id));
  const [policy, set] = useState(initial),
    [user, U] = useState(directory.members[0]?.username ?? ""),
    [message, status] = useState(""),
    [busy, B] = useState(false),
    [stale, S] = useState(false);
  const member = directory.members.find((m) => m.username === user);
  const candidates = directory.members
    .filter((m) => m.role === "student")
    .map((m) => ({ code: m.username, title: m.name }));
  function editGroup(id: string, patch: Partial<M["Group"]>) {
    set((p) => ({
      ...p,
      groups: p.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    }));
  }
  function individual(feature: string, value: string) {
    set((p) => ({
      ...p,
      individuals: [
        ...p.individuals.filter(
          (i) => i.username !== user || i.feature !== feature,
        ),
        ...(value === "inherit"
          ? []
          : [{ username: user, feature, allowed: value === "allow" }]),
      ],
    }));
  }
  async function save() {
    B(true);
    try {
      const r = await fetch(
        "/api/centers/" + encodeURIComponent(center) + "/group-policy",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(policy),
        },
      );
      if (!r.ok) {
        const e = await r.json();
        status(e.message);
        S(r.status === 409);
        return;
      }
      status("تنظیمات ذخیره شد.");
      setPersisted(policy.groups.map((g) => g.id));
      set((p) => ({ ...p, revision: p.revision + 1 }));
      router.refresh();
    } catch {
      status("ارتباط قطع شد. پیش از ارسال مجدد صفحه را بازخوانی کنید.");
      S(true);
    } finally {
      B(false);
    }
  }
  return (
    <form
      className="stack member-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={busy || stale} className="stack">
        <section className="card">
          <Checks
            label="امکانات فعال مرکز"
            choices={directory.features}
            selected={policy.enabled}
            change={(enabled) => set({ ...policy, enabled })}
          />
        </section>
        <section className="card stack">
          <h2>گروه‌های داوطلبان</h2>
          {policy.groups.map((g) => (
            <fieldset className="card stack" key={g.id}>
              <label>
                نام گروه
                <input
                  required
                  maxLength={120}
                  value={g.title}
                  onChange={(e) => editGroup(g.id, { title: e.target.value })}
                />
              </label>
              <Checks
                label="داوطلبان گروه"
                choices={candidates}
                selected={g.members}
                change={(members) => editGroup(g.id, { members })}
              />
              <Checks
                label="امکانات گروه"
                choices={directory.features}
                selected={g.features}
                change={(features) => editGroup(g.id, { features })}
              />
              {persisted.includes(g.id) ? (
                JSON.stringify(policy) === JSON.stringify(initial) ? (
                  <DeleteButton
                    center={center}
                    resource="groups"
                    recordKey={g.id}
                    onSuccess={() => softReload()}
                  />
                ) : (
                  <small>
                    پیش از حذف گروه، تغییرات را ذخیره و صفحه را بازخوانی کنید.
                  </small>
                )
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    set({
                      ...policy,
                      groups: policy.groups.filter(
                        (other) => other.id !== g.id,
                      ),
                    })
                  }
                >
                  حذف گروه ثبت‌نشده
                </button>
              )}
            </fieldset>
          ))}
          <button
            type="button"
            onClick={() =>
              set({
                ...policy,
                groups: [
                  ...policy.groups,
                  {
                    id: crypto.randomUUID(),
                    title: "",
                    members: [],
                    features: [],
                  },
                ],
              })
            }
          >
            افزودن گروه
          </button>
        </section>
        <section className="card stack">
          <h2>استثنای فردی</h2>
          <label>
            عضو مرکز
            <select value={user} onChange={(e) => U(e.target.value)}>
              {directory.members.map((m) => (
                <option key={m.username} value={m.username}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          {directory.features.map((f) => {
            const rule = policy.individuals.find(
              (i) => i.username === user && i.feature === f.code,
            );
            return (
              <label key={f.code}>
                {f.title}
                <select
                  value={rule ? (rule.allowed ? "allow" : "deny") : "inherit"}
                  onChange={(e) => individual(f.code, e.target.value)}
                >
                  <option value="inherit">طبق گروه‌ها</option>
                  <option value="allow">اجازهٔ فردی</option>
                  <option value="deny">منع فردی</option>
                </select>
              </label>
            );
          })}
          <h2>دسترسی ثبت‌شدهٔ عضو</h2>
          <FeatureDecisions items={member?.decisions ?? []} />
        </section>
        <button>ثبت تنظیمات دسترسی</button>
      </fieldset>
      {message && <p role="status">{message}</p>}
      {stale && (
        <button type="button" onClick={() => softReload()}>
          بازخوانی تنظیمات
        </button>
      )}
    </form>
  );
}
