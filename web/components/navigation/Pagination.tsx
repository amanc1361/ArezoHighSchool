"use client";
import { PaginationSurface } from "./PaginationSurface";
export function Pagination({
  page,
  total,
  size,
  onChange,
  disabled = false,
  label,
}: {
  page: number;
  total: number;
  size: number;
  onChange: (page: number) => void;
  disabled?: boolean;
  label: string;
}) {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)));
  return (
    <PaginationSurface
      page={page}
      total={total}
      size={size}
      label={label}
      previous={
        <button
          type="button"
          disabled={disabled || page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <span aria-hidden>→</span> قبلی
        </button>
      }
      next={
        <button
          type="button"
          disabled={disabled || page >= pages}
          onClick={() => onChange(page + 1)}
        >
          بعدی <span aria-hidden>←</span>
        </button>
      }
    />
  );
}
