import { candidateData } from "../../../../../../features/attempts/server";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { MarkingEditor } from "../../../../../../features/marking/Editor";
import type { components } from "../../../../../../features/identity/schema";
import "../../../../../../features/marking/marking.css";
export const metadata = { title: "ارزیابی پاسخ‌برگ | آرزو" };
export default async function Sheet({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params,
    value = await candidateData<components["schemas"]["MarkingSheet"]>(
      center,
      "/marking/" + encodeURIComponent(id),
    );
  if (!value) return <p>پاسخ‌برگ پیدا نشد یا اختیار ارزیابی آن را ندارید.</p>;
  const workspace = await currentWorkspace(center);
  return (
    <MarkingEditor
      key={value.id}
      center={center}
      initial={value}
      reviewPermission={workspace?.grants.includes("answers.review")}
    />
  );
}
