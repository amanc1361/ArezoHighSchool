import type { Scopes } from "./types";
export function ScopeBadges({ scopes }: { scopes: Scopes }) {
  return (
    <span className="guardian-scopes">
      {scopes.enrollment && <span>پروندهٔ تحصیلی</span>}
      {scopes.classes && <span>کلاس‌ها</span>}
      {scopes.units && <span>درس‌ها</span>}
      {scopes.attendance && <span>گزارش حضور</span>}
      {scopes.learning && <span>فعالیت‌ها و نتایج</span>}
      {!Object.values(scopes).some(Boolean) && <small>بدون دسترسی</small>}
    </span>
  );
}
