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
  compact = false,
}: {
  center: string;
  title: string;
  description: string;
  back?: { href: string; label: string };
  children: ReactNode;
  compact?: boolean;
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
    <section className={compact ? "classroom-shell class-register-shell" : "classroom-shell"}>
      <PageHeader title={title} description={compact ? undefined : description} back={back} />
      {children}
    </section>
  );
}
