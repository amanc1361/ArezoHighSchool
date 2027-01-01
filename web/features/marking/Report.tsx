import "../printing/printing.css";
import { PrintBrandLogo, PrintCenterTitle } from "../printing/PrintBrand";
import type { components } from "../identity/schema";
type Report = components["schemas"]["MarkingReport"];
export const points = (n: number | null) =>
  n === null ? "در انتظار ارزیابی" : (n / 100).toLocaleString("fa");
export function ReportTable({ value, studentName, centerTitle }: { value: Report; studentName?: string; centerTitle?: string }) {
  return (
    <section className="stack print-report-document" data-print-document>
      <header className="print-report-heading print-only"><PrintBrandLogo/><h1>{value.title}</h1><p><PrintCenterTitle fallback={centerTitle}/></p>{studentName && <p>هنرجو: {studentName}</p>}<p>{value.version>0 ? "کارنامهٔ منتشرشده" : "پیش‌نویس تصحیح؛ نتیجهٔ نهایی نیست"}</p>{value.publishedAt && <p>زمان انتشار: {new Date(value.publishedAt).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})}</p>}</header>
      <h2>{value.version>0?"نمره‌ها و بازخورد":"پیش‌نمایش نمره‌های ثبت‌شده"}</h2>
      {value.keyVersion > 0 && <p>مبنای تصحیح: نسخهٔ کلید {value.keyVersion.toLocaleString("fa")}</p>}
      <p className="marking-result-score">
        {value.pending > 0
          ? `${value.pending.toLocaleString("fa")} سؤال در انتظار ارزیابی است؛ مجموع نهایی هنوز مشخص نیست.`
          : `نمرهٔ کل: ${points(value.score100)} از ${points(value.points100)}`}
      </p>
      <div
        className="marking-table-scroll marking-report-scroll"
        tabIndex={0}
        role="region"
        aria-label="جدول نمره‌ها و بازخورد"
      >
        <table role="table">
          <caption>نمره و بازخورد هر سؤال</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">سؤال</th>
              <th role="columnheader" scope="col">نمره</th>
              <th role="columnheader" scope="col">بارم</th>
              <th role="columnheader" scope="col">بازخورد</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {value.rows.map((r, i) => (
              <tr role="row" key={r.questionId}>
                <th role="rowheader" scope="row">
                  {(i + 1).toLocaleString("fa")} · {r.prompt}
                </th>
                <td role="cell" data-label="نمره">{points(r.score100)}</td>
                <td role="cell" data-label="بارم">{points(r.points100)}</td>
                <td role="cell" data-label="بازخورد">{r.feedback || "بازخوردی ثبت نشده است."}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
