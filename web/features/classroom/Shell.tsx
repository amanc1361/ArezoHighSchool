import type { ReactNode } from "react";
import { currentWorkspace } from "../identity/server";
import { PageHeader } from "../workspace/PageHeader";
import "./classroom.css";
export async function Shell({
  center,
  title,
  description,
  back,
  children,
}: {
  center: string;
  title: string;
  description: string;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  const w = await currentWorkspace(center);
  if (
    !w?.grants.some((g) =>
      [
        "classroom.manage",
        "classroom.mine",
        "assignments.manage",
        "grades.edit",
        "grades.publish",
      ].includes(g),
    )
  )
    return <p>اختیار ورود به میزکار درس را ندارید.</p>;
  return (
    <section>
      <PageHeader title={title} description={description} back={back} />
      {children}
    </section>
  );
}
