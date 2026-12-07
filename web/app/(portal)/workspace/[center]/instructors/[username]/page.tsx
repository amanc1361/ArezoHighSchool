import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { educationData } from "../../../../../../features/education/server";
import type { Year, Page } from "../../../../../../features/education/types";
import type { Instructor } from "../../../../../../features/instructors/types";
import { InstructorEditor } from "../../../../../../features/instructors/InstructorEditor";
import "../instructors.css";
export default async function InstructorProfile({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; username: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { center, username } = await params,
    query = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w ||
    !w.grants.some((g) => g === "education.view" || g === "education.manage")
  )
    return <p>اختیار مشاهدهٔ مشخصات تدریس را ندارید.</p>;
  const years = query.year
      ? await educationData<Page<Year>>(
          center,
          "/years?id=" + encodeURIComponent(query.year),
        )
      : null,
    year = years?.items[0];
  const data = year
    ? await educationData<Instructor>(
        center,
        "/instructors/" + encodeURIComponent(username) + "?yearId=" + year.id,
      )
    : null;
  return (
    <section className="instructors-page">
      <PageHeader
        title="مشخصات تدریس دبیر"
        description={year?.title}
        back={{
          href:
            "/workspace/" +
            encodeURIComponent(center) +
            "/instructors" +
            (year ? "?year=" + year.id : ""),
          label: "فهرست دبیران",
        }}
      />
      {data && year ? (
        <InstructorEditor
          key={username + year.id}
          center={center}
          year={year}
          initial={data}
          canEdit={w.grants.includes("education.manage")}
        />
      ) : (
        <div className="instructor-empty">
          <h2>دبیر یا سال تحصیلی در این مرکز پیدا نشد</h2>
          <p>از فهرست دبیران، یک عضو فعال و سال معتبر انتخاب کنید.</p>
        </div>
      )}
    </section>
  );
}
