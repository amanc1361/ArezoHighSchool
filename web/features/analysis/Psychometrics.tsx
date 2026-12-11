import type { components } from "../identity/schema";
const number = (n: number) => n.toLocaleString("fa", { maximumFractionDigits: 3 });
const statusText: Record<string, string> = {
 too_few_questions: "برای این محاسبه حداقل دو سؤال لازم است.",
 insufficient_sample: "تعداد کارنامه‌های واجد شرایط به حداقل اجرایی نرسیده است.",
 constant_total: "مجموع نمره‌ها در این نمونه ثابت است؛ آلفا تعریف نمی‌شود.",
 constant_item: "نمرهٔ این سؤال در نمونه ثابت است؛ همبستگی تعریف نمی‌شود.",
 constant_rest: "مجموع نمرهٔ سایر سؤال‌ها ثابت است؛ همبستگی تعریف نمی‌شود.",
 numeric_error: "محاسبه از نظر عددی پایدار نبود؛ داده‌های گزارش نیاز به بررسی دارند.",
 question_limit: "این برش، محاسبهٔ شاخص‌ها را تا ۲۰۰ سؤال پشتیبانی می‌کند.",
};
export function Reliability({ data }: { data: components["schemas"]["ReliabilityAnalysis"] }) {
 return <section className="analysis-reliability"><h2>همسانی درونی آزمون</h2><p>آلفای کرونباخِ نمرات خام، با بارم‌های اصلی آزمون. این شاخص به‌تنهایی اعتبار یا تک‌بعدی‌بودن آزمون را ثابت نمی‌کند.</p>
 <dl className="analysis-score-summary"><div><dt>کارنامهٔ واجد شرایط مشترک</dt><dd>{number(data.sample)}</dd></div><div><dt>خارج از محاسبه</dt><dd>{number(data.excluded)}</dd></div><div><dt>آلفای کرونباخ</dt><dd>{data.alpha === null ? "قابل محاسبه نیست" : <bdi dir="ltr">{number(data.alpha)}</bdi>}</dd></div></dl>
 {data.alpha === null && <p className="analysis-hint">{statusText[data.status] ?? "شاخص در دسترس نیست."}</p>}
 {data.alpha !== null && data.alpha < 0 && <p className="analysis-statistic-note">آلفا منفی است؛ جهت نمره‌گذاری و همخوانی محتوای سؤال‌ها نیاز به بررسی تخصصی دارد. مقدار به صفر تبدیل نشده است.</p>}
 <p className="analysis-hint">حداقل اجرایی: {number(data.minimum)} کارنامهٔ مشترک برای {number(data.questionCount)} سؤال. این حداقل تضمین دقت آماری نیست؛ پوشش ناقص می‌تواند نمونه را گزینشی کند.</p>
 <details className="analysis-statistic-method"><summary>مبنای نمونه و روش محاسبه</summary><div><p>برای همهٔ سؤال‌ها یک جمعیت مشترک به کار می‌رود: آخرین تلاش تحویل‌شدهٔ هر هنرجو، با آخرین کارنامهٔ کاملِ نسخهٔ کلید انتخابی و ثبت ارائهٔ همهٔ سؤال‌ها با همان نسخه. نمرهٔ هر سؤال، بارم و مجموع کارنامه باید با هم سازگار باشند. پاسخ یا نمرهٔ ناموجود با صفر پر نمی‌شود.</p>
 <ul><li>{number(data.noReport)} مورد بدون کارنامهٔ کامل هم‌نسخه</li><li>{number(data.unobserved)} مورد بدون ثبت ارائهٔ کامل همهٔ سؤال‌ها</li><li>{number(data.incompatible)} مورد با نسخه یا نمره‌های ناسازگار</li>{data.notEvaluated > 0 && <li>{number(data.notEvaluated)} مورد خارج از دامنهٔ محاسبهٔ این برش</li>}</ul>
 <p>آلفا از واریانس نمره‌های خام سؤال‌ها و مجموع آن‌ها محاسبه می‌شود؛ بارم‌ها یکسان‌سازی نمی‌شوند. تمیز هر سؤال، همبستگی پیرسون با مجموع نمرهٔ بقیهٔ سؤال‌هاست و سهم خود سؤال از مجموع حذف می‌شود.</p><p>این شاخص‌ها توصیفی‌اند؛ رتبهٔ هنرجو، فاصلهٔ اطمینان یا حکم خودکار حذف سؤال تولید نمی‌کنند. <a href="https://stats.oarc.ucla.edu/spss/faq/what-does-cronbachs-alpha-mean/">روش و تفسیر آلفا — UCLA</a></p></div></details>
 </section>;
}
export function Discrimination({ data, minimum }: { data: components["schemas"]["ItemDiscrimination"]; minimum: number }) {
 return <section className="analysis-discrimination"><h3>تمیز سؤال</h3><p>همبستگی نمرهٔ این سؤال با مجموع نمرهٔ سایر سؤال‌ها: <strong>{data.correlation === null ? "قابل محاسبه نیست" : <bdi dir="ltr">{number(data.correlation)}</bdi>}</strong></p>
 <p className="analysis-hint">بر پایهٔ {number(data.sample)} کارنامهٔ مشترکِ همهٔ سؤال‌ها؛ حداقل اجرایی {number(minimum)} مورد است. این مخرج ممکن است از تعداد ارائهٔ همین سؤال کمتر باشد.</p>
 {data.correlation === null && <p className="analysis-hint">{statusText[data.status] ?? "شاخص در دسترس نیست."}</p>}
 {data.correlation !== null && data.correlation < 0 && <p className="analysis-statistic-note">همبستگی منفی است؛ محتوا و نمره‌گذاری این سؤال را بررسی کنید. از این عدد به‌تنهایی دربارهٔ حذف سؤال تصمیم نگیرید.</p>}
 </section>;
}
