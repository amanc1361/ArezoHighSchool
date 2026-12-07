import Link from "next/link";
import { printHref, type PrintRequest } from "./print-source";
export function PrintLink({
  center,
  request,
}: {
  center: string;
  request: PrintRequest;
}) {
  return (
    <Link
      prefetch={false}
      target="_blank"
      rel="noopener noreferrer"
      className="report-print-link"
      href={printHref(center, request)}
    >
      پیش‌نمایش چاپ / PDF{" "}
      <span className="ui-visually-hidden">در برگهٔ جدید</span>
    </Link>
  );
}
