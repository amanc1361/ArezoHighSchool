import type { components } from "../identity/schema";
type Report = components["schemas"]["MarkingReport"];
export const points = (n: number | null) =>
  n === null ? "در انتظار ارزیابی" : (n / 100).toLocaleString("fa");
export function ReportTable({ value }: { value: Report }) {
  return (
    <section className="stack">
      <h2>
        {value.version > 0
          ? "کارنامهٔ نسخهٔ " + value.version.toLocaleString("fa")
          : "نتیجهٔ موقت تصحیح"}
      </h2>
      {value.keyVersion > 0 && <p>مبنای تصحیح: نسخهٔ کلید {value.keyVersion.toLocaleString("fa")}</p>}
      <p>
        {value.pending > 0
          ? `${value.pending.toLocaleString("fa")} سؤال در انتظار ارزیابی است؛ مجموع نهایی هنوز مشخص نیست.`
          : `نمرهٔ کل: ${points(value.score100)} از ${points(value.points100)}`}
      </p>
      <p className="marking-table-hint">
        برای دیدن بازخورد کامل، جدول را به طرفین حرکت دهید.
      </p>
      <div
        className="marking-table-scroll"
        tabIndex={0}
        role="region"
        aria-label="جدول نمره‌ها و بازخورد"
      >
        <table>
          <caption>نمره و بازخورد هر سؤال</caption>
          <thead>
            <tr>
              <th scope="col">سؤال</th>
              <th scope="col">نمره</th>
              <th scope="col">بارم</th>
              <th scope="col">بازخورد</th>
            </tr>
          </thead>
          <tbody>
            {value.rows.map((r, i) => (
              <tr key={r.questionId}>
                <th scope="row">
                  {(i + 1).toLocaleString("fa")} · {r.prompt}
                </th>
                <td>{points(r.score100)}</td>
                <td>{points(r.points100)}</td>
                <td>{r.feedback || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
