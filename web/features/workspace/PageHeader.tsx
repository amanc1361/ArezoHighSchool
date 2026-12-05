import Link from "next/link";
export function PageHeader({
  title,
  description,
  back,
}: {
  title: string;
  description?: string;
  back?: { href: string; label: string };
}) {
  return (
    <div className="workspace-page-heading">
      {back && (
        <Link className="workspace-back" href={back.href}>
          <span aria-hidden>→</span>
          {back.label}
        </Link>
      )}
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
    </div>
  );
}
