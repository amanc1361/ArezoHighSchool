import { educationData } from "../../../../../features/education/server";
import { currentWorkspace } from "../../../../../features/identity/server";
import { AvailabilityForm } from "../../../../../features/instructors/AvailabilityForm";
import type { AvailabilityYear } from "../../../../../features/instructors/types";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import "../instructors/instructors.css";

export default async function AvailabilityPage({ params, searchParams }: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (workspace?.role !== "teacher") return <p>این بخش برای دبیران مرکز در دسترس است.</p>;

  const years = await educationData<AvailabilityYear[]>(center, "/my-availability");
  const { year } = await searchParams;
  return (
    <section className="instructors-page">
      <PageHeader title="زمان‌های آزاد من" description="روزها و ساعت‌هایی را که می‌توانید تدریس کنید به مدیریت مدرسه اعلام کنید." />
      {years?.length ? (
        <AvailabilityForm key={center} center={center} initial={years} initialYear={year} />
      ) : (
        <div className="instructor-empty">
          <h2>{years ? "هنوز سال تحصیلی فعالی تعریف نشده است" : "دسترسی به زمان‌های آزاد در دسترس نیست"}</h2>
          {years && <p>پس از تعریف سال تحصیلی توسط مدیریت، می‌توانید زمان‌های آزاد خود را ثبت کنید.</p>}
        </div>
      )}
    </section>
  );
}
