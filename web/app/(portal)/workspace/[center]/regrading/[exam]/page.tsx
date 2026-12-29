import type { components } from "../../../../../../features/identity/schema";
import { candidateData } from "../../../../../../features/attempts/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { RegradeEditor } from "../../../../../../features/regrading/Editor";
import "../../../../../../features/marking/marking.css";
import "../../../../../../features/regrading/regrading.css";
export const metadata = { title: "پیش‌نمایش تغییر کلید | آرزو" };
export default async function Regrade({ params }: { params: Promise<{ center: string; exam: string }> }) {
 const { center, exam } = await params;
 const data = await candidateData<components["schemas"]["RegradeExam"]>(center, "/regrading/" + encodeURIComponent(exam));
 if (!data) return <p>آزمون یا اختیار اصلاح کلید در دسترس نیست.</p>;
 return <section className="stack regrade-page"><PageHeader title={data.title} description="اصلاح کلید و پیش‌نمایش بازتصحیح" back={{ href: `/workspace/${encodeURIComponent(center)}/regrading`, label: "آزمون‌های بازتصحیح" }} /><RegradeEditor center={center} initial={data} /></section>;
}
