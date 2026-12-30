"use client";
import { useId, type ComponentType } from "react";
import { kinds, newPart, type Draft, type Part } from "../formats";
type Props = { value: Draft; onChange: (patch: Partial<Draft>) => void };
function Points({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <label>
      {label}
      <input
        name="partPoints"
        inputMode="decimal"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
function ChoiceFields({ value: d, onChange: change }: Props) {
  const name = useId();
  return (
    <fieldset className="question-format-fields question-choice-fields">
      <legend>گزینه‌ها و کلید</legend>
      <p className="question-help">
        {d.kind === "single_choice"
          ? "یک پاسخ صحیح انتخاب کنید."
          : "همهٔ پاسخ‌های صحیح را انتخاب کنید؛ تصحیح بر اساس تطابق کامل مجموعه است."}
      </p>
      {d.options.map((o, i) => (
        <div className="question-format-row" key={o.id} data-correct={d.correct.includes(o.id) || undefined}>
          <label className="question-format-check">
            <input
              type={d.kind === "single_choice" ? "radio" : "checkbox"}
              name={name}
              checked={d.correct.includes(o.id)}
              onChange={(e) =>
                change({
                  correct:
                    d.kind === "single_choice"
                      ? [o.id]
                      : e.target.checked
                        ? [...d.correct, o.id]
                        : d.correct.filter((id) => id !== o.id),
                })
              }
            />
            <span className="ui-visually-hidden">گزینهٔ صحیح {(i + 1).toLocaleString("fa")}</span>
            <span className="q-option-letter" aria-hidden="true">
              {["الف", "ب", "ج", "د", "ه", "و", "ز", "ح"][i] || (i + 1).toLocaleString("fa")}
            </span>
          </label>
          {d.correct.includes(o.id) && (
            <span className="q-correct-tag" aria-hidden="true">✓ پاسخ درست</span>
          )}
          <label className="question-option-text">
            <span className="ui-visually-hidden">متن گزینهٔ {(i + 1).toLocaleString("fa")}</span>
            <input
              name="optionText"
              placeholder={"گزینهٔ " + (i + 1).toLocaleString("fa")}
              required
              maxLength={4000}
              value={o.text}
              onChange={(e) =>
                change({
                  options: d.options.map((v) =>
                    v.id === o.id ? { ...v, text: e.target.value } : v,
                  ),
                })
              }
            />
          </label>
          {d.options.length > 2 && (
            <button
              type="button"
              className="question-remove-option"
              aria-label={"حذف گزینهٔ " + (i + 1).toLocaleString("fa")}
              onClick={() =>
                change({
                  options: d.options.filter((v) => v.id !== o.id),
                  correct: d.correct.filter((id) => id !== o.id),
                })
              }
            >
              <span aria-hidden="true">×</span>
            </button>
          )}
        </div>
      ))}
      {d.options.length < 8 && (
        <button
          type="button"
          onClick={() =>
            change({
              options: [...d.options, { id: crypto.randomUUID(), text: "" }],
            })
          }
        >
          افزودن گزینه
        </button>
      )}
      <label className="question-format-check">
        <input
          type="checkbox"
          checked={d.fixedOrder}
          onChange={(e) => change({ fixedOrder: e.target.checked })}
        />
        ترتیب گزینه‌ها ثابت بماند
      </label>
    </fieldset>
  );
}
function PartFields({ value: d, onChange: change }: Props) {
  const family = kinds[d.kind].family;
  const single = d.kind === "true_false" || d.kind === "short_answer";
  const edit = (id: string, patch: Partial<Part>) =>
    change({
      parts: d.parts.map((v) => (v.id === id ? { ...v, ...patch } : v)),
    });
  return (
    <fieldset className="question-format-fields">
      <legend>
        {family === "truth" ? "گزاره‌ها و کلید" : "اجزای پاسخ و معادل‌ها"}
      </legend>
      <p className="question-help">
        بارم هر جزء را مشخص کنید؛ جمع آن‌ها باید برابر بارم کل باشد.
      </p>
      {d.parts.map((p, i) => (
        <div className="question-format-row" key={p.id}>
          <label>
            {family === "truth" ? "متن گزارهٔ " : "عنوان جزء "}
            {(i + 1).toLocaleString("fa")}
            <textarea
              aria-label={
                (family === "truth" ? "متن گزارهٔ " : "عنوان جزء ") +
                (i + 1).toLocaleString("fa")
              }
              name="partText"
              required
              maxLength={family === "truth" ? 4000 : 1000}
              rows={2}
              value={p.text}
              onChange={(e) => edit(p.id, { text: e.target.value })}
            />
          </label>
          <Points
            label={"بارم جزء " + (i + 1).toLocaleString("fa")}
            value={p.points}
            onChange={(points) => edit(p.id, { points })}
          />
          {family === "truth" ? (
            <label>
              کلید گزارهٔ {(i + 1).toLocaleString("fa")}
              <select
                aria-label={"کلید گزارهٔ " + (i + 1).toLocaleString("fa")}
                required
                value={p.truth}
                onChange={(e) => edit(p.id, { truth: e.target.value })}
              >
                <option value="">انتخاب کنید</option>
                <option value="true">درست</option>
                <option value="false">نادرست</option>
              </select>
            </label>
          ) : (
            <label>
              پاسخ‌های پذیرفته‌شدهٔ جزء {(i + 1).toLocaleString("fa")}
              <small>
                هر پاسخ مجاز در یک خط مستقل؛ مترادف‌های دیگر خودکار پذیرفته
                نمی‌شوند.
              </small>
              <textarea
                aria-label={
                  "پاسخ‌های پذیرفته‌شدهٔ جزء " + (i + 1).toLocaleString("fa")
                }
                name="acceptedAnswers"
                required
                rows={3}
                value={p.accepted}
                maxLength={120000}
                onChange={(e) => edit(p.id, { accepted: e.target.value })}
              />
            </label>
          )}
          {!single && d.parts.length > 1 && (
            <button
              type="button"
              onClick={() =>
                change({ parts: d.parts.filter((v) => v.id !== p.id) })
              }
            >
              حذف جزء {(i + 1).toLocaleString("fa")}
            </button>
          )}
        </div>
      ))}
      {!single && d.parts.length < 30 && (
        <button
          type="button"
          onClick={() =>
            change({ parts: [...d.parts, newPart(crypto.randomUUID())] })
          }
        >
          افزودن جزء
        </button>
      )}
    </fieldset>
  );
}
function WrittenFields({ value: d, onChange: change }: Props) {
  return (
    <fieldset className="question-format-fields">
      <legend>پاسخ و روبریک ارزیابی</legend>
      <p className="question-help">
        نمرهٔ این سؤال تا ارزیابی دبیر مشخص نیست. کلید و راهنمای زیر در پیش‌نمایش
        داوطلب نمایش داده نمی‌شوند.
      </p>
      <label>
        حداکثر نویسهٔ پاسخ
        <input
          name="maxCharacters"
          inputMode="numeric"
          required
          value={d.maxCharacters}
          onChange={(e) => change({ maxCharacters: e.target.value })}
        />
      </label>
      {d.kind !== "essay" && (
        <label>
          حداکثر فایل پاسخ
          <input
            name="maxFiles"
            inputMode="numeric"
            required
            value={d.maxFiles}
            onChange={(e) => change({ maxFiles: e.target.value })}
          />
          <small>بین یک تا پنج فایل؛ صفر نویسه یعنی پاسخ فقط فایل است.</small>
        </label>
      )}
      <label>
        پاسخ نمونهٔ خصوصی
        <textarea
          rows={3}
          maxLength={20000}
          aria-label="پاسخ نمونهٔ خصوصی"
          value={d.modelResponse}
          onChange={(e) => change({ modelResponse: e.target.value })}
        />
      </label>
      {d.criteria.map((c, i) => (
        <div className="question-format-row" key={c.id}>
          <label>
            عنوان معیار {(i + 1).toLocaleString("fa")}
            <input
              required
              maxLength={1000}
              value={c.title}
              onChange={(e) =>
                change({
                  criteria: d.criteria.map((v) =>
                    v.id === c.id ? { ...v, title: e.target.value } : v,
                  ),
                })
              }
            />
          </label>
          <Points
            label={"بارم معیار " + (i + 1).toLocaleString("fa")}
            value={c.points}
            onChange={(points) =>
              change({
                criteria: d.criteria.map((v) =>
                  v.id === c.id ? { ...v, points } : v,
                ),
              })
            }
          />
          <label>
            راهنمای خصوصی معیار {(i + 1).toLocaleString("fa")}
            <textarea
              rows={2}
              maxLength={4000}
              aria-label={"راهنمای خصوصی معیار " + (i + 1).toLocaleString("fa")}
              value={c.guide}
              onChange={(e) =>
                change({
                  criteria: d.criteria.map((v) =>
                    v.id === c.id ? { ...v, guide: e.target.value } : v,
                  ),
                })
              }
            />
          </label>
          {d.criteria.length > 1 && (
            <button
              type="button"
              onClick={() =>
                change({ criteria: d.criteria.filter((v) => v.id !== c.id) })
              }
            >
              حذف معیار {(i + 1).toLocaleString("fa")}
            </button>
          )}
        </div>
      ))}
      {d.criteria.length < 30 && (
        <button
          type="button"
          onClick={() =>
            change({
              criteria: [
                ...d.criteria,
                {
                  id: crypto.randomUUID(),
                  title: "",
                  points: "0.5",
                  guide: "",
                },
              ],
            })
          }
        >
          افزودن معیار
        </button>
      )}
    </fieldset>
  );
}
function MatchingFields({ value: d, onChange: change }: Props) {
  return (
    <fieldset className="question-format-fields">
      <legend>دو ستون و کلید تطبیق</legend>
      <p className="question-help">
        هر عبارت به یک گزینهٔ متفاوت وصل می‌شود. کلید اتصال فقط برای مؤلف و
        مشاهده‌کنندهٔ مجاز است.
      </p>
      <h3>ستون پاسخ‌ها</h3>
      {d.options.map((o, i) => (
        <div className="question-format-row" key={o.id}>
          <label>
            گزینهٔ تطبیق {(i + 1).toLocaleString("fa")}
            <input
              required
              maxLength={4000}
              value={o.text}
              onChange={(e) =>
                change({
                  options: d.options.map((v) =>
                    v.id === o.id ? { ...v, text: e.target.value } : v,
                  ),
                })
              }
            />
          </label>
          {d.options.length > 2 && (
            <button
              type="button"
              onClick={() =>
                change({
                  options: d.options.filter((v) => v.id !== o.id),
                  parts: d.parts.map((p) =>
                    p.match === o.id ? { ...p, match: "" } : p,
                  ),
                })
              }
            >
              حذف پاسخ {(i + 1).toLocaleString("fa")}
            </button>
          )}
        </div>
      ))}
      {d.options.length < 30 && (
        <button
          type="button"
          onClick={() =>
            change({
              options: [...d.options, { id: crypto.randomUUID(), text: "" }],
            })
          }
        >
          افزودن پاسخ تطبیق
        </button>
      )}
      <h3>ستون عبارت‌ها</h3>
      {d.parts.map((p, i) => (
        <div className="question-format-row" key={p.id}>
          <label>
            عبارت تطبیق {(i + 1).toLocaleString("fa")}
            <input
              required
              maxLength={4000}
              value={p.text}
              onChange={(e) =>
                change({
                  parts: d.parts.map((v) =>
                    v.id === p.id ? { ...v, text: e.target.value } : v,
                  ),
                })
              }
            />
          </label>
          <Points
            label={"بارم عبارت " + (i + 1).toLocaleString("fa")}
            value={p.points}
            onChange={(points) =>
              change({
                parts: d.parts.map((v) =>
                  v.id === p.id ? { ...v, points } : v,
                ),
              })
            }
          />
          <label>
            پاسخ درست عبارت {(i + 1).toLocaleString("fa")}
            <select
              aria-label={"پاسخ درست عبارت " + (i + 1).toLocaleString("fa")}
              required
              value={p.match}
              onChange={(e) =>
                change({
                  parts: d.parts.map((v) =>
                    v.id === p.id ? { ...v, match: e.target.value } : v,
                  ),
                })
              }
            >
              <option value="">انتخاب کنید</option>
              {d.options.map((o, j) => (
                <option key={o.id} value={o.id}>
                  {(j + 1).toLocaleString("fa")} · {o.text || "متن پاسخ"}
                </option>
              ))}
            </select>
          </label>
          {d.parts.length > 2 && (
            <button
              type="button"
              onClick={() =>
                change({ parts: d.parts.filter((v) => v.id !== p.id) })
              }
            >
              حذف عبارت {(i + 1).toLocaleString("fa")}
            </button>
          )}
        </div>
      ))}
      {d.parts.length < 30 && (
        <button
          type="button"
          onClick={() =>
            change({ parts: [...d.parts, newPart(crypto.randomUUID())] })
          }
        >
          افزودن عبارت
        </button>
      )}
    </fieldset>
  );
}
const fields: Record<string, ComponentType<Props>> = {
  choice: ChoiceFields,
  truth: PartFields,
  text: PartFields,
  written: WrittenFields,
  matching: MatchingFields,
};
export function FormatFields(props: Props) {
  const Fields = fields[kinds[props.value.kind].family];
  return <Fields {...props} />;
}
