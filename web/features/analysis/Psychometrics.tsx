import type { components } from "../identity/schema";
import { Donut, fa } from "./Visuals";

const statusText: Record<string, string> = {
  too_few_questions: "برای این محاسبه حداقل دو سؤال لازم است.",
  insufficient_sample: "تعداد کارنامه‌های واجد شرایط به حداقل اجرایی نرسیده است.",
  constant_total: "مجموع نمره‌ها در این نمونه ثابت است؛ آلفا تعریف نمی‌شود.",
  constant_item: "نمرهٔ این سؤال در نمونه ثابت است؛ همبستگی تعریف نمی‌شود.",
  constant_rest: "مجموع نمرهٔ سایر سؤال‌ها ثابت است؛ همبستگی تعریف نمی‌شود.",
  numeric_error: "محاسبه از نظر عددی پایدار نبود؛ داده‌های گزارش نیاز به بررسی دارند.",
  question_limit: "این برش، محاسبهٔ شاخص‌ها را تا ۲۰۰ سؤال پشتیبانی می‌کند.",
};

function alphaVerdict(alpha: number | null): { label: string; tone: string } {
  if (alpha === null) return { label: "قابل محاسبه نیست", tone: "none" };
  if (alpha < 0) return { label: "منفی — نیازمند بررسی", tone: "hard" };
  if (alpha >= 0.8) return { label: "همسانی خوب", tone: "easy" };
  if (alpha >= 0.7) return { label: "همسانی قابل قبول", tone: "medium" };
  if (alpha >= 0.6) return { label: "همسانی مرزی", tone: "medium" };
  return { label: "همسانی ضعیف", tone: "hard" };
}

export function Reliability({ data }: { data: components["schemas"]["ReliabilityAnalysis"] }) {
  const verdict = alphaVerdict(data.alpha);
  return (
    <section className="av-card analysis-reliability" aria-labelledby="av-rel-title">
      <header className="av-card-head">
        <h2 id="av-rel-title">همسانی درونی آزمون <small>آلفای کرونباخ</small></h2>
        <span className={`av-chip av-chip-${verdict.tone}`}>{verdict.label}</span>
      </header>
      <div className="av-rel-layout">
        <Donut value={data.alpha === null ? null : data.alpha * 100}
          label={data.alpha === null ? "—" : <bdi dir="ltr">{fa(data.alpha, 2)}</bdi>}
          sub="آلفای کرونباخ" tone={data.alpha !== null && data.alpha < 0.6 ? "magenta" : "blue"} size={118} />
        <dl className="av-mini-kpis av-mini-kpis-3">
          <div><dt>کارنامهٔ مشترک</dt><dd>{fa(data.sample, 0)}</dd></div>
          <div><dt>خارج از محاسبه</dt><dd>{fa(data.excluded, 0)}</dd></div>
          <div><dt>تعداد سؤال</dt><dd>{fa(data.questionCount, 0)}</dd></div>
        </dl>
      </div>
      {data.alpha === null && <p className="av-note">{statusText[data.status] ?? "شاخص در دسترس نیست."}</p>}
      {data.alpha !== null && data.alpha < 0 && (
        <p className="av-alert">آلفا منفی است؛ جهت نمره‌گذاری و همخوانی محتوای سؤال‌ها نیاز به بررسی تخصصی دارد. مقدار به صفر تبدیل نشده است.</p>
      )}
      <details className="av-details analysis-statistic-method">
        <summary>مبنای نمونه و روش محاسبه</summary>
        <div>
          <p>آلفای کرونباخِ نمرات خام با بارم‌های اصلی آزمون است و به‌تنهایی اعتبار یا تک‌بعدی‌بودن آزمون را ثابت نمی‌کند. برچسب‌های «خوب/قابل قبول/مرزی/ضعیف» فقط راهنمای تقریبی خواندن‌اند. حداقل اجرایی {fa(data.minimum, 0)} کارنامهٔ مشترک برای {fa(data.questionCount, 0)} سؤال است و تضمین دقت آماری نیست؛ پوشش ناقص می‌تواند نمونه را گزینشی کند.</p>
          <p>برای همهٔ سؤال‌ها یک جمعیت مشترک به کار می‌رود: آخرین تلاش تحویل‌شدهٔ هر هنرجو، با آخرین کارنامهٔ کاملِ نسخهٔ کلید انتخابی و ثبت ارائهٔ همهٔ سؤال‌ها با همان نسخه. نمرهٔ هر سؤال، بارم و مجموع کارنامه باید با هم سازگار باشند. پاسخ یا نمرهٔ ناموجود با صفر پر نمی‌شود.</p>
          <ul>
            <li>{fa(data.noReport, 0)} مورد بدون کارنامهٔ کامل هم‌نسخه</li>
            <li>{fa(data.unobserved, 0)} مورد بدون ثبت ارائهٔ کامل همهٔ سؤال‌ها</li>
            <li>{fa(data.incompatible, 0)} مورد با نسخه یا نمره‌های ناسازگار</li>
            {data.notEvaluated > 0 && <li>{fa(data.notEvaluated, 0)} مورد خارج از دامنهٔ محاسبهٔ این برش</li>}
          </ul>
          <p>آلفا از واریانس نمره‌های خام سؤال‌ها و مجموع آن‌ها محاسبه می‌شود؛ بارم‌ها یکسان‌سازی نمی‌شوند. تمیز هر سؤال، همبستگی پیرسون با مجموع نمرهٔ بقیهٔ سؤال‌هاست و سهم خود سؤال از مجموع حذف می‌شود. این شاخص‌ها توصیفی‌اند؛ رتبهٔ هنرجو، فاصلهٔ اطمینان یا حکم خودکار حذف سؤال تولید نمی‌کنند. <a href="https://stats.oarc.ucla.edu/spss/faq/what-does-cronbachs-alpha-mean/">روش و تفسیر آلفا — UCLA</a></p>
        </div>
      </details>
    </section>
  );
}

function discVerdict(r: number | null): { label: string; tone: string } {
  if (r === null) return { label: "قابل محاسبه نیست", tone: "none" };
  if (r < 0) return { label: "منفی — بررسی کنید", tone: "hard" };
  if (r >= 0.3) return { label: "تمیز خوب", tone: "easy" };
  if (r >= 0.2) return { label: "تمیز متوسط", tone: "medium" };
  return { label: "تمیز ضعیف", tone: "hard" };
}

export function Discrimination({ data, minimum }: { data: components["schemas"]["ItemDiscrimination"]; minimum: number }) {
  const r = data.correlation;
  const verdict = discVerdict(r);
  // marker position on a -1..+1 scale (RTL: +1 at inline-start/right)
  const pos = r === null ? 50 : ((1 - Math.min(1, Math.max(-1, r))) / 2) * 100;
  return (
    <section className="av-sub analysis-discrimination" aria-label="تمیز سؤال">
      <div className="av-disc-head">
        <h3>تمیز سؤال</h3>
        <span className={`av-chip av-chip-${verdict.tone}`}>{verdict.label}</span>
        <strong className="av-disc-value">{r === null ? "—" : <bdi dir="ltr">{fa(r, 2)}</bdi>}</strong>
      </div>
      <div className="av-disc-scale" role="img"
        aria-label={r === null ? "تمیز سؤال قابل محاسبه نیست" : `همبستگی تمیز سؤال ${fa(r, 2)} از بازهٔ منفی یک تا مثبت یک`}>
        <span className="av-disc-zone av-disc-good" />
        <span className="av-disc-zone av-disc-weak" />
        <span className="av-disc-zone av-disc-neg" />
        {r !== null && <span className="av-disc-marker" style={{ insetInlineStart: `calc(${pos}% - 7px)` }} />}
      </div>
      <div className="av-disc-labels" aria-hidden="true"><span>+۱ خوب</span><span>۰</span><span>۱− ضعیف</span></div>
      <p className="av-note">
        همبستگی نمرهٔ این سؤال با مجموع سایر سؤال‌ها؛ بر پایهٔ {fa(data.sample, 0)} کارنامهٔ مشترک (حداقل {fa(minimum, 0)}).
        {r === null && <> {statusText[data.status] ?? "شاخص در دسترس نیست."}</>}
      </p>
      {r !== null && r < 0 && (
        <p className="av-alert">همبستگی منفی است؛ محتوا و نمره‌گذاری این سؤال را بررسی کنید. از این عدد به‌تنهایی دربارهٔ حذف سؤال تصمیم نگیرید.</p>
      )}
    </section>
  );
}
