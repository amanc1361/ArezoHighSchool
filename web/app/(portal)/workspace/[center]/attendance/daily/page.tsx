import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { DailyAttendance } from "../../../../../../features/attendance/DailyAttendance";
import "../attendance.css";
export default async function Daily({ params }: { params: Promise<{center:string}> }) {
 const {center}=await params,w=await currentWorkspace(center);
 if(!w?.grants.includes("attendance.daily"))return <p>اختیار مشاهدهٔ روزانهٔ حضور کل مدرسه را ندارید.</p>;
 const canOpen=w.grants.some((g)=>["attendance.view","attendance.manage","attendance.reopen"].includes(g));
 return <section className="attendance-daily-page"><PageHeader title="حضور و غیاب روزانهٔ مدرسه" description="خلاصهٔ هر دانش‌آموز بر اساس دفترهای همان روز؛ با تفکیک دفترهای نهایی‌نشده" /><DailyAttendance key={center} center={center} canOpen={canOpen} /></section>;
}
