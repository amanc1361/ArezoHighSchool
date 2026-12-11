"use client";
import { useId } from "react";
import type { components } from "../identity/schema";
import { kinds } from "../questions/formats";
type S = components["schemas"];
type Key = S["QuestionStructuredKey"];
export function KeyFields({ item, value, onChange }: {
  item: S["RegradeKeyQuestion"]; value: Key; onChange: (key: Key) => void;
}) {
  const name = useId(), q = item.question, kind = q.kind || "single_choice";
  const family = kinds[kind].family;
  if (family === "choice") {
    const body = q.body as S["QuestionChoiceBody"], key = value as S["QuestionChoiceKey"];
    return <fieldset className="regrade-key-fields"><legend>کلید پاسخ جدید</legend>
      {body.options.map((option, i) => <label className="regrade-check" key={option.id}>
        <input type={kind === "single_choice" ? "radio" : "checkbox"} name={name}
          checked={key.correct.includes(option.id)} onChange={(e) => onChange({ correct: kind === "single_choice" ? [option.id] : e.target.checked ? [...key.correct, option.id] : key.correct.filter((id) => id !== option.id) })} />
        <span>گزینهٔ {(i + 1).toLocaleString("fa")}: {option.text}</span>
      </label>)}
    </fieldset>;
  }
  if (family === "truth") {
    const body = q.body as S["QuestionTruthBody"], key = value as S["QuestionTruthKey"];
    return <fieldset className="regrade-key-fields"><legend>کلید گزاره‌ها</legend>
      {body.parts.map((part) => <fieldset className="regrade-truth" key={part.id}><legend>{part.text}</legend>
        {[true, false].map((answer) => <label className="regrade-check" key={String(answer)}>
          <input type="radio" name={name + part.id} checked={key.correct[part.id] === answer} onChange={() => onChange({ correct: { ...key.correct, [part.id]: answer } })} />
          {answer ? "درست" : "نادرست"}
        </label>)}
      </fieldset>)}
    </fieldset>;
  }
  if (family === "text") {
    const body = q.body as S["QuestionTextBody"], key = value as S["QuestionTextKey"];
    return <fieldset className="regrade-key-fields"><legend>پاسخ‌های پذیرفته‌شده</legend>
      <p>هر معادل را در یک خط وارد کنید. متن سؤال و بارم جزءها تغییر نمی‌کنند.</p>
      {body.parts.map((part) => <label className="stack" key={part.id}>{part.label}
        <textarea name={name + part.id} required maxLength={16000} rows={3} value={(key.accepted[part.id] || []).join("\n")}
          onChange={(e) => onChange({ accepted: { ...key.accepted, [part.id]: e.target.value.split("\n") } })} />
      </label>)}
    </fieldset>;
  }
  if (family === "matching") {
    const body = q.body as S["QuestionMatchBody"], key = value as S["QuestionMatchKey"];
    return <fieldset className="regrade-key-fields"><legend>تطبیق صحیح</legend>
      {body.left.map((part) => <label className="stack" key={part.id}>{part.text}
        <select name={name + part.id} required value={key.pairs[part.id] || ""} onChange={(e) => onChange({ pairs: { ...key.pairs, [part.id]: e.target.value } })}>
          <option value="">پاسخ را انتخاب کنید</option>
          {body.right.map((option) => <option key={option.id} value={option.id}>{option.text}</option>)}
        </select>
      </label>)}
    </fieldset>;
  }
  return null;
}
