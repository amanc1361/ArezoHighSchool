import { candidateData } from "../../../../../../../features/attempts/server";
import {
  ReviewScreen,
  AppealScreen,
} from "../../../../../../../features/reviewing/Screen";
import type { components } from "../../../../../../../features/identity/schema";
import "../../../../../../../features/marking/marking.css";
export const metadata = { title: "بررسی مستقل | آرزو" };
export default async function Review({
  params,
}: {
  params: Promise<{ center: string; kind: string; id: string }>;
}) {
  const { center, kind, id } = await params;
  if (kind === "review") {
    const v = await candidateData<components["schemas"]["MarkingReview"]>(
      center,
      "/reviews/" + encodeURIComponent(id),
    );
    return v ? (
      <ReviewScreen key={v.id} center={center} initial={v} />
    ) : (
      <p>بازبینی پیدا نشد یا اجازهٔ آن را ندارید.</p>
    );
  }
  if (kind === "appeal") {
    const v = await candidateData<components["schemas"]["AppealDetail"]>(
      center,
      "/appeals/" + encodeURIComponent(id),
    );
    return v ? (
      <AppealScreen key={v.appeal.id} center={center} initial={v} />
    ) : (
      <p>اعتراض پیدا نشد یا اجازهٔ آن را ندارید.</p>
    );
  }
  return <p>مسیر بررسی معتبر نیست.</p>;
}
