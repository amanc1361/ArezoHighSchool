import type { components } from "../identity/schema";
import { StackBar, fa, clampPct } from "./Visuals";

export function RubricAnalysis({ question, minimum }: { question: components["schemas"]["QuestionAnalysis"]; minimum: number }) {
  const rubric = question.rubric;
  if (!rubric) return null;
  const CriterionHeading = rubric.groups.length > 1 ? "h5" : "h4";
  return (
    <section className="av-sub analysis-rubric" aria-label="تحلیل ریزمعیارها">
      <h3>ریزمعیارها <small>{fa(rubric.captured, 0)} سابقهٔ معتبر از {fa(question.observed, 0)} ارائه · {fa(rubric.unavailable, 0)} بدون سابقه</small></h3>
      {!rubric.groups.length && (
        <p className="av-empty-inline">هنوز سابقهٔ منتشرشدهٔ ریزمعیار برای این سؤال و نسخهٔ کلید در دسترس نیست. پس از انتشار کارنامه‌ها، میانگین هر معیار اینجا دیده می‌شود.</p>
      )}
      {rubric.groups.map((group, index) => (
        <div className="analysis-rubric-group" key={group.id}>
          {rubric.groups.length > 1 && <h4>تعریف معیار {fa(index + 1, 0)}</h4>}
          <p className="av-note">بر پایهٔ {fa(group.sample, 0)} کارنامه با همین تعریف؛ تعریف‌های متفاوت با هم میانگین‌گیری نمی‌شوند.</p>
          <ul className="av-criteria" role="list">
            {group.criteria.map((criterion) => (
              <li key={criterion.id} className="av-criterion">
                <div className="av-criterion-head">
                  <CriterionHeading>{criterion.title}</CriterionHeading>
                  <span className="av-criterion-mean">
                    {criterion.meanPercent === null ? "دادهٔ ناکافی" : `${fa(criterion.meanPercent)}٪`}
                    <small>
                      {criterion.meanScore100 === null
                        ? `بارم ${fa(criterion.points100 / 100, 2)}`
                        : `${fa(criterion.meanScore100 / 100, 2)} از ${fa(criterion.points100 / 100, 2)} نمره`}
                    </small>
                  </span>
                </div>
                {criterion.meanPercent !== null && (
                  <span className="av-meter" aria-hidden="true">
                    <span style={{ inlineSize: `${clampPct(criterion.meanPercent)}%` }} />
                  </span>
                )}
                <StackBar
                  ariaLabel={`توزیع نمرهٔ معیار ${criterion.title}: صفر ${fa(criterion.zero, 0)}، جزئی ${fa(criterion.partial, 0)}، کامل ${fa(criterion.full, 0)}`}
                  segments={[
                    { label: "کامل", value: criterion.full, tone: "full" },
                    { label: "جزئی", value: criterion.partial, tone: "partial" },
                    { label: "صفر", value: criterion.zero, tone: "zero" },
                  ]}
                />
              </li>
            ))}
          </ul>
          {group.sample < minimum && (
            <p className="av-note">برای میانگین هر معیار، حداقل {fa(minimum, 0)} سابقهٔ معتبر با همین تعریف لازم است؛ شمارها فعلاً توصیفی‌اند.</p>
          )}
        </div>
      ))}
      <p className="av-note">فقط معیارها و نمره‌های ثبت‌شده هنگام انتشار کارنامهٔ هم‌نسخه وارد تحلیل می‌شوند؛ ریزمعیار کارنامه‌های قدیمی یا منتشرنشده از نمرهٔ کل حدس زده نمی‌شود.</p>
    </section>
  );
}
