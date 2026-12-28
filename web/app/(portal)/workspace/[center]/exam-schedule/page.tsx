import { currentWorkspace } from "../../../../../features/identity/server";
import { ExamSchedule } from "../../../../../features/exam-schedule/ExamSchedule";

export default async function ExamSchedulePage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (
    !workspace?.grants.some(
      (code) => code === "exams.schedule.view" || code === "exams.schedule.manage",
    )
  )
    return <p>به برنامهٔ امتحانات این مرکز دسترسی ندارید.</p>;
  return <ExamSchedule key={center} center={center} />;
}
