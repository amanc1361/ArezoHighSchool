"use client";
import { useId } from "react";
import type { components } from "../identity/schema";
import { PersianDateTimeField } from "../../components/forms/PersianDateTimeField";
import { normalizeDigits } from "../../lib/locale";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
type M = components["schemas"];
type C = M["ExamContent"];
export const defaultRules = (): M["ExamRules"] => ({
  attempts: 1,
  shuffleQuestions: false,
  shuffleOptions: false,
  backtracking: true,
  resultMode: "manual",
  resultSelection:"latest",
  resultLocal: "",
  exceptions: [],
});
export function Sections({
  content,
  change,
}: {
  content: C;
  change: (p: Partial<C>) => void;
}) {
  const sections = content.sections ?? [];
  return (
    <section className="exam-section stack">
      <h2>بخش‌بندی آزمون</h2>
      <p>
        بخش‌بندی اختیاری است. در صورت ساخت بخش، پیش از انتشار همهٔ سؤال‌ها را
        دقیقاً به یک بخش اختصاص دهید.
      </p>
      {sections.map((s, i) => (
        <fieldset key={s.id}>
          <legend>بخش {(i + 1).toLocaleString("fa")}</legend>
          <label>
            عنوان بخش
            <input
              name="sectionTitle"
              value={s.title}
              maxLength={300}
              onChange={(e) =>
                change({
                  sections: sections.map((v, j) =>
                    j === i ? { ...v, title: e.target.value } : v,
                  ),
                })
              }
            />
          </label>
          <label>
            راهنمای بخش
            <textarea
              name="sectionInstructions"
              value={s.instructions}
              maxLength={12000}
              onChange={(e) =>
                change({
                  sections: sections.map((v, j) =>
                    j === i ? { ...v, instructions: e.target.value } : v,
                  ),
                })
              }
            />
          </label>
          <button
            type="button"
            onClick={() =>
              change({ sections: sections.filter((_, j) => j !== i) })
            }
          >
            حذف بخش {(i + 1).toLocaleString("fa")}
          </button>
          <button
            type="button"
            onClick={() =>
              change({
                sections: sections.map((v, j) => ({
                  ...v,
                  questions: j === i ? content.questions.map((q) => q.id) : [],
                })),
              })
            }
          >
            اختصاص همهٔ سؤال‌ها به این بخش
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={sections.length >= 20}
        onClick={() =>
          change({
            sections: [
              ...sections,
              {
                id: crypto.randomUUID(),
                title: "بخش " + (sections.length + 1).toLocaleString("fa"),
                instructions: "",
                questions: [],
              },
            ],
          })
        }
      >
        افزودن بخش
      </button>
      {sections.length > 0 &&
        content.questions.map((q, i) => (
          <label key={q.id}>
            بخش سؤال {(i + 1).toLocaleString("fa")}
            <select
              name="questionSection"
              value={sections.find((s) => s.questions.includes(q.id))?.id ?? ""}
              onChange={(e) =>
                change({
                  sections: sections.map((s) => ({
                    ...s,
                    questions: [
                      ...s.questions.filter((id) => id !== q.id),
                      ...(s.id === e.target.value ? [q.id] : []),
                    ],
                  })),
                })
              }
            >
              <option value="">بدون بخش</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
        ))}
    </section>
  );
}
export function RulesFields({
  center,
  content,
  change,
}: {
  center: string;
  content: C;
  change: (p: Partial<C>) => void;
}) {
  const r = content.rules ?? defaultRules();
  const id = useId();
  const edit = (p: Partial<M["ExamRules"]>) =>
    change({ rules: { ...r, ...p } });
  const number = (s: string) => Number(normalizeDigits(s));
  return (
    <section className="exam-section stack">
      <h2>قوانین شرکت</h2>
      <label>
        تعداد تلاش مجاز
        <input
          name="attempts"
          inputMode="numeric"
          value={r.attempts}
          onChange={(e) => edit({ attempts: number(e.target.value) })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          name="shuffleQuestions"
          checked={r.shuffleQuestions}
          onChange={(e) => edit({ shuffleQuestions: e.target.checked })}
        />
        ترتیب تصادفی سؤال‌ها با حفظ گروه مرجع و بخش
      </label>
      <label>
        <input
          type="checkbox"
          name="shuffleOptions"
          checked={r.shuffleOptions}
          onChange={(e) => edit({ shuffleOptions: e.target.checked })}
        />
        ترتیب تصادفی گزینه‌ها، به‌جز سؤال‌های دارای ترتیب ثابت
      </label>
      <label>
        <input
          type="checkbox"
          name="backtracking"
          checked={r.backtracking}
          onChange={(e) => edit({ backtracking: e.target.checked })}
        />
        اجازهٔ بازگشت به سؤال قبلی
      </label>
      <h3>استثناهای فردی</h3>
      <p>
        فرد باید در مخاطبان مجاز آزمون باشد. زمان انتشار برنامه‌ریزی‌شدهٔ نتیجه
        باید پس از آخرین مهلت فردی باشد.
      </p>
      {r.exceptions.map((x, i) => (
        <fieldset className="stack" key={i}>
          <legend>استثنای {(i + 1).toLocaleString("fa")}</legend>
          <label htmlFor={id + "user" + i}>نام کاربری داوطلب</label>
          <input
            id={id + "user" + i}
            name="exceptionUsername"
            value={x.username}
            readOnly
          />
          <label>
            مدت فردی، دقیقه
            <input
              name="exceptionMinutes"
              inputMode="numeric"
              value={x.minutes}
              onChange={(e) =>
                edit({
                  exceptions: r.exceptions.map((v, j) =>
                    j === i ? { ...v, minutes: number(e.target.value) } : v,
                  ),
                })
              }
            />
          </label>
          <label>
            تعداد تلاش فردی
            <input
              name="exceptionAttempts"
              inputMode="numeric"
              value={x.attempts}
              onChange={(e) =>
                edit({
                  exceptions: r.exceptions.map((v, j) =>
                    j === i ? { ...v, attempts: number(e.target.value) } : v,
                  ),
                })
              }
            />
          </label>
          <PersianDateTimeField
            label="آغاز دسترسی فردی"
            value={x.opensLocal}
            onChange={(opensLocal) =>
              edit({
                exceptions: r.exceptions.map((v, j) =>
                  j === i ? { ...v, opensLocal } : v,
                ),
              })
            }
          />
          <PersianDateTimeField
            label="پایان دسترسی فردی"
            value={x.closesLocal}
            onChange={(closesLocal) =>
              edit({
                exceptions: r.exceptions.map((v, j) =>
                  j === i ? { ...v, closesLocal } : v,
                ),
              })
            }
          />
          <button
            type="button"
            onClick={() =>
              edit({ exceptions: r.exceptions.filter((_, j) => j !== i) })
            }
          >
            حذف استثنا
          </button>
        </fieldset>
      ))}
      <AsyncRecordPicker<M["ExamAudienceChoice"]>
        endpoint={`/api/centers/${encodeURIComponent(center)}/exams/audience-sources?kind=users`}
        label="افزودن استثنای فردی"
        value=""
        onChange={(v) => {
          if (!r.exceptions.some((x) => x.username === v.id))
            edit({
              exceptions: [
                ...r.exceptions,
                {
                  username: v.id,
                  minutes: content.minutes || 30,
                  attempts: r.attempts,
                  opensLocal: content.opensLocal,
                  closesLocal: content.closesLocal,
                },
              ],
            });
        }}
      />
    </section>
  );
}
export function MarkingFields({
  content,
  change,
}: {
  content: C;
  change: (p: Partial<C>) => void;
}) {
  const id = useId();
  const r = content.rules ?? defaultRules(),
    m = content.marking ?? {
      version: 1,
      method: "full-credit",
      wrong100: 0,
      blank100: 0,
    };
  return (
    <section className="exam-section stack">
      <h2>نمره و انتشار نتیجه</h2>
      <p>
        پاسخ عینی با بارم سؤال یا جزء تصحیح می‌شود. سؤال تشریحی، فایل و اثر هنری
        تا ارزیابی روبریک، نمرهٔ نامشخص دارند.
      </p>
      <label htmlFor={id + "method"}>روش نمره‌دهی</label>
      <select
        id={id + "method"}
        name="markingMethod"
        value={m.method}
        onChange={(e) =>
          change({
            marking: {
              ...m,
              method: e.target.value,
              wrong100: 0,
              blank100: 0,
            },
          })
        }
      >
        <option value="full-credit">درست با بارم کامل، غلط و سفید صفر</option>
        <option value="penalty">کسر نمرهٔ ثابت برای غلط یا سفید</option>
      </select>
      {m.method === "penalty" &&
        (["wrong100", "blank100"] as const).map((k) => (
          <label key={k}>
            {k === "wrong100"
              ? "مقدار کسر برای پاسخ غلط"
              : "مقدار کسر برای پاسخ سفید"}
            <input
              name={k}
              inputMode="decimal"
              value={-m[k] / 100}
              onChange={(e) =>
                change({
                  marking: {
                    ...m,
                    [k]: -Math.round(
                      Number(
                        normalizeDigits(e.target.value).replace("٫", "."),
                      ) * 100,
                    ),
                  },
                })
              }
            />
          </label>
        ))}
      <label htmlFor={id+"selection"}>مبنای نتیجه از بین تلاش‌ها</label>
      <select id={id+"selection"} name="resultSelection" aria-describedby={id+"selection-help"} value={r.resultSelection??"latest"} onChange={e=>change({rules:{...r,resultSelection:e.target.value as "latest"|"best"}})}>
       <option value="latest">آخرین تلاش تحویل‌شده</option><option value="best">بهترین نمرهٔ منتشرشده</option>
      </select>
      <p id={id+"selection-help"}>در «آخرین تلاش»، کارنامهٔ منتشرنشده با نمرهٔ قبلی جایگزین نمی‌شود. در «بهترین نمره»، فقط کارنامه‌های کامل و منتشرشدهٔ یک نسخهٔ کلید مقایسه می‌شوند؛ نتیجه با وجود تلاشِ در انتظار، موقت است. نمرهٔ مساوی با تحویل جدیدتر تعیین می‌شود.</p>
      <label htmlFor={id + "result"}>انتشار نتیجه</label>
      <select
        id={id + "result"}
        name="resultMode"
        value={r.resultMode}
        onChange={(e) =>
          change({
            rules: {
              ...r,
              resultMode: e.target.value as M["ExamRules"]["resultMode"],
            },
          })
        }
      >
        <option value="manual">با تأیید دبیر</option>
        <option value="after_due">
          پس از پایان مهلت همهٔ داوطلبان و تکمیل ارزیابی
        </option>
        <option value="scheduled">زمان مشخص، پس از تکمیل ارزیابی</option>
      </select>
      {r.resultMode === "scheduled" && (
        <PersianDateTimeField
          label="موعد انتشار نتیجه"
          value={r.resultLocal}
          onChange={(resultLocal) => change({ rules: { ...r, resultLocal } })}
        />
      )}
    </section>
  );
}
