import { ListBackLink } from "./ListNavigation";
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
        <ListBackLink className="workspace-back" href={back.href}>
          <span aria-hidden>→</span>
          {back.label}
        </ListBackLink>
      )}
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
    </div>
  );
}
