import type { components } from "../identity/schema";
const number = (n: number) => n.toLocaleString("fa", { maximumFractionDigits: 2 });
export function RubricAnalysis({ question, minimum }: { question: components["schemas"]["QuestionAnalysis"]; minimum: number }) {
 const rubric = question.rubric;
 if (!rubric) return null;
 const CriterionHeading = rubric.groups.length > 1 ? "h5" : "h4";
 return <section className="analysis-rubric"><h3>تحلیل ریزمعیارها</h3>
 <p><strong>{number(rubric.captured)}</strong> ارائه با سابقهٔ معتبرِ ریزمعیار، از {number(question.observed)} ارائهٔ ثبت‌شده؛ <strong>{number(rubric.unavailable)}</strong> مورد بدون سابقهٔ معتبر، خارج از محاسبهٔ معیارها.</p>
 <p className="analysis-hint">فقط معیارها و نمره‌های ثبت‌شده هنگام انتشار کارنامهٔ هم‌نسخه وارد تحلیل می‌شوند. ریزمعیار کارنامه‌های قدیمی یا منتشرنشده از نمرهٔ کل حدس زده نمی‌شود.</p>
 {!rubric.groups.length && <p className="analysis-rubric-empty">هنوز سابقهٔ منتشرشدهٔ ریزمعیار برای این سؤال و نسخهٔ کلید در دسترس نیست.</p>}
 {rubric.groups.map((group, index) => <div className="analysis-rubric-group" key={group.id}>
 {rubric.groups.length > 1 && <h4>تعریف معیار {number(index + 1)}</h4>}
 <p className="analysis-meta">بر پایهٔ {number(group.sample)} کارنامه با همین تعریف معیار؛ تعریف‌های متفاوت با هم میانگین‌گیری نمی‌شوند.</p>
 <ul className="analysis-criteria" role="list">{group.criteria.map(criterion => <li key={criterion.id}><CriterionHeading>{criterion.title}</CriterionHeading><p className="analysis-hint">بارم معیار: {number(criterion.points100 / 100)} نمره</p>
 <dl className="analysis-criteria-counts"><div><dt>نمرهٔ صفر</dt><dd>{number(criterion.zero)}</dd></div><div><dt>نمرهٔ جزئی</dt><dd>{number(criterion.partial)}</dd></div><div><dt>نمرهٔ کامل</dt><dd>{number(criterion.full)}</dd></div></dl>
 <p>میانگین معیار: <strong>{criterion.meanScore100 === null ? "دادهٔ ناکافی" : `${number(criterion.meanScore100 / 100)} از ${number(criterion.points100 / 100)} نمره`}</strong>{criterion.meanPercent !== null && <> · {number(criterion.meanPercent)}٪ از بارم معیار</>}</p>
 </li>)}</ul>
 {group.sample < minimum && <p className="analysis-hint">برای میانگین هر معیار، حداقل {number(minimum)} سابقهٔ معتبر با همین تعریف لازم است؛ شمارها فعلاً توصیفی‌اند.</p>}
 </div>)}
 </section>;
}
