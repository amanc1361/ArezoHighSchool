import { candidateData } from "../../../../../../features/attempts/server";
import { Screen } from "../../../../../../features/attempts/Screen";
import type { components } from "../../../../../../features/identity/schema";
import "../../../../../../features/attempts/attempts.css";
export const metadata = { title: "پاسخ‌برگ آزمون | آرزو" };
export default async function Attempt({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params;
  const v = await candidateData<components["schemas"]["AttemptView"]>(
    center,
    "/attempts/" + encodeURIComponent(id),
  );
  if (!v) return <p>پاسخ‌برگ پیدا نشد یا دسترسی آن قطع شده است.</p>;
  return <Screen key={v.id} center={center} initial={v} />;
}
