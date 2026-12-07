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
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <nav className="attendance-pagination" aria-label={label}>
      <button
        type="button"
        disabled={disabled || page <= 1}
        onClick={() => onChange(page - 1)}
      >
        قبلی
      </button>
      <span>
        صفحهٔ {page.toLocaleString("fa")} از {pages.toLocaleString("fa")}
      </span>
      <button
        type="button"
        disabled={disabled || page >= pages}
        onClick={() => onChange(page + 1)}
      >
        بعدی
      </button>
    </nav>
  );
}
