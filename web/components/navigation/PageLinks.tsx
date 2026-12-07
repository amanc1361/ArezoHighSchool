import Link from "next/link";
import { PaginationSurface } from "./PaginationSurface";
export function PageLinks({
  page,
  total,
  size,
  label,
  href,
}: {
  page: number;
  total: number;
  size: number;
  label: string;
  href: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)));
  return (
    <PaginationSurface
      page={page}
      total={total}
      size={size}
      label={label}
      previous={
        page > 1 ? (
          <Link prefetch={false} href={href(page - 1)}>
            <span aria-hidden>→</span> قبلی
          </Link>
        ) : (
          <span aria-disabled="true">→ قبلی</span>
        )
      }
      next={
        page < pages ? (
          <Link prefetch={false} href={href(page + 1)}>
            بعدی <span aria-hidden>←</span>
          </Link>
        ) : (
          <span aria-disabled="true">بعدی ←</span>
        )
      }
    />
  );
}
