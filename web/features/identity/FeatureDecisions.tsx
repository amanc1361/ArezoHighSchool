import type { components } from "./schema";
type Decision = components["schemas"]["Decision"];
const reasons: Record<Decision["reason"], string> = {
  inactive: "عضویت غیرفعال",
  disabled: "امکان در مرکز خاموش است",
  "individual-deny": "منع فردی",
  "individual-allow": "اجازهٔ فردی",
  group: "اجازه از گروه",
  unassigned: "اجازه‌ای تعیین نشده است",
};
export function FeatureDecisions({ items }: { items: Decision[] }) {
  if (!items.length) return null;
  return (
    <ul className="feature-decisions" aria-label="وضعیت دسترسی امکانات آموزشی">
      {items.map((d) => (
        <li key={d.code}>
          <strong>{d.title}</strong>
          <span>{reasons[d.reason]} {d.reason === "group" && d.groups.join("، ")}</span>
        </li>
      ))}
    </ul>
  );
}
