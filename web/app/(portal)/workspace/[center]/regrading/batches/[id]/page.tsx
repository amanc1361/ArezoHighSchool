import type { components } from "../../../../../../../features/identity/schema";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { candidateData } from "../../../../../../../features/attempts/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { RegradeBatch } from "../../../../../../../features/regrading/Batch";
import "../../../../../../../features/marking/marking.css";
import "../../../../../../../features/regrading/regrading.css";
export const metadata = { title: "اثر بازتصحیح گروهی | آرزو" };
export default async function Batch({ params }: { params: Promise<{ center: string; id: string }> }) {
 const { center, id } = await params;
 const [data, workspace] = await Promise.all([candidateData<components["schemas"]["RegradeBatch"]>(center, "/regrading/batches/" + encodeURIComponent(id)), currentWorkspace(center)]);
 if (!data) return <p>این پیش‌نمایش در دسترس حساب شما نیست.</p>;
 return <section className="stack regrade-page"><PageHeader title={data.title} description={data.appliedAt ? "بازتصحیح ثبت‌شده" : "پیش‌نمایش اثر تغییر کلید"} /><RegradeBatch center={center} initial={data} canOpenMarking={!!workspace?.grants.some((grant) => ["answers.grade", "results.publish"].includes(grant))} /></section>;
}
