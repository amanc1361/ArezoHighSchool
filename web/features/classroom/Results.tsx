import Link from "next/link";
import { score, type BoardRow } from "./types";
import type { components } from "../identity/schema";
type Learner = components["schemas"]["LearningLearner"];
function reviewLabel(p: Learner) {
  return p.review
    ? p.review.submissionVersion !== p.submissionVersion
      ? "مربوط به تحویل قبلی"
      : p.review.status === "exempt"
        ? "معاف"
        : score(p.review.score)
    : "ارزیابی‌نشده";
}
function publishedLabel(p: Learner) {
  return p.publishedReview
    ? p.publishedReview.status === "exempt"
      ? "معاف"
      : score(p.publishedReview.score)
    : "منتشر نشده";
}
export function GradebookResults({ items }: { items: BoardRow[] }) {
  return (
    <>
      <div className="learning-result-cards">
        {items.map((r) => (
          <article key={r.accountId}>
            <header>
              <strong>{r.name}</strong>
              <span className="learning-result-score">
                {r.weightedScore === null
                  ? "بدون نمره"
                  : <bdi>{score(r.weightedScore) + " از ۲۰"}</bdi>}
              </span>
            </header>
            {r.pending > 0 && (
              <p>نتیجهٔ جزئی؛ موارد منتشرنشده در میانگین صفر محسوب نمی‌شوند.</p>
            )}
            <dl>
              <div>
                <dt>ارزیابی منتشرشده</dt>
                <dd>{r.evaluated.toLocaleString("fa")}</dd>
              </div>
              <div>
                <dt>بدون نتیجه</dt>
                <dd>{r.pending.toLocaleString("fa")}</dd>
              </div>
              <div>
                <dt>معاف</dt>
                <dd>{r.exempt.toLocaleString("fa")}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
      <div className="learning-table-wrap learning-results-table">
        <table>
          <thead>
            <tr>
              <th>هنرجو</th>
              <th>ارزیابی منتشرشده</th>
              <th>بدون نتیجهٔ منتشرشده</th>
              <th>معاف</th>
              <th>میانگین منتشرشده از ۲۰</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.accountId}>
                <td>{r.name}</td>
                <td>{r.evaluated.toLocaleString("fa")}</td>
                <td>{r.pending.toLocaleString("fa")}</td>
                <td>{r.exempt.toLocaleString("fa")}</td>
                <td>
                  {r.weightedScore === null
                    ? "بدون نمره"
                    : score(r.weightedScore)}
                  {r.pending > 0 && <small>نتیجهٔ جزئی</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
export function LearnerResults({
  items,
  workRoot,
}: {
  items: Learner[];
  workRoot: string;
}) {
  return (
    <>
      <div className="learning-result-cards">
        {items.map((p) => (
          <article key={p.accountId} className="review-row">
            <span className="review-avatar" aria-hidden>{p.name.charAt(0)}</span>
            <h3>{p.name}</h3>
            <span className={p.review ? "review-pill review-pill-done" : "review-pill"}>{p.review ? "بررسی‌شده" : p.submissionVersion ? "منتظر بررسی" : "تحویل‌نشده"}</span>
            <p>
              {p.submissionVersion
                ? `تحویل نسخهٔ ${p.submissionVersion.toLocaleString("fa")}`
                : "بدون تحویل"}
              {p.late ? " · دیرهنگام" : ""}
            </p>
            <dl>
              <div>
                <dt>ارزیابی جاری</dt>
                <dd>{reviewLabel(p)}</dd>
              </div>
              <div>
                <dt>نتیجهٔ منتشرشده</dt>
                <dd>{publishedLabel(p)}</dd>
              </div>
            </dl>
            <Link className="learning-link" href={workRoot + p.accountId}>
              تحویل و بازخورد ←
            </Link>
          </article>
        ))}
      </div>
      <div className="learning-table-wrap learning-results-table">
        <table>
          <thead>
            <tr>
              <th>هنرجو</th>
              <th>تحویل</th>
              <th>ارزیابی جاری دبیر</th>
              <th>نتیجهٔ منتشرشده</th>
              <th>عملیات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.accountId}>
                <td>{p.name}</td>
                <td>
                  {p.submissionVersion
                    ? `نسخهٔ ${p.submissionVersion.toLocaleString("fa")}`
                    : "بدون تحویل"}
                  {p.late && <small>دیرهنگام</small>}
                </td>
                <td>{reviewLabel(p)}</td>
                <td>{publishedLabel(p)}</td>
                <td>
                  <Link href={workRoot + p.accountId}>تحویل و بازخورد ←</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
