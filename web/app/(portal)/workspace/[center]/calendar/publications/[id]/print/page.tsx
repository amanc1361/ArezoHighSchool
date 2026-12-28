import Link from "next/link";
import { notFound } from "next/navigation";
import { publicationData } from "../../../../../../../../features/publications/server";
import {
  PrintSchedule,
  type PrintDocument,
} from "../../../../../../../../features/publications/PrintSchedule";
import "./print.css";
export default async function PrintPage({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params;
  const data = await publicationData<PrintDocument>(
    center,
    "/" + encodeURIComponent(id) + "/print",
  );
  if (!data) notFound();
  return (
    <>
      <Link
        className="print-back"
        href={`/workspace/${encodeURIComponent(center)}/calendar/publications/${encodeURIComponent(id)}`}
      >
        ← بازگشت به نسخهٔ منتشرشده
      </Link>
      <PrintSchedule document={data} center={center} />
    </>
  );
}
