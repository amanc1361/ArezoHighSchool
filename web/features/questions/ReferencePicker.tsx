"use client";
import Link from "next/link";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import type { components } from "../identity/schema";
type S = components["schemas"];
export function ReferencePicker({
  center,
  value,
  onChange,
}: {
  center: string;
  value?: S["QuestionReferenceSnapshot"];
  onChange: (value: S["QuestionReferenceSnapshot"] | undefined) => void;
}) {
  return (
    <section className="question-section">
      <h2>مرجع مشترک</h2>
      <p className="question-help">
        اختیاری؛ متن یا تصویر یک مرجع را در چند سؤال استفاده کنید. نسخهٔ
        انتخاب‌شده با ذخیرهٔ سؤال ثابت می‌ماند.
      </p>
      <AsyncRecordPicker<S["QuestionReferenceRecord"]>
        label="مرجع مشترک سؤال"
        endpoint={`/api/centers/${encodeURIComponent(center)}/questions/references`}
        value={value?.id || ""}
        selectedTitle={
          value
            ? `${value.title} · نسخهٔ ${value.version.toLocaleString("fa")}`
            : undefined
        }
        onChange={(item) => {
          const { id, version, title, text, imageId, alt, source } = item;
          onChange({ id, version, title, text, imageId, alt, source });
        }}
      />
      <div className="question-reference-actions">
        {value && (
          <button type="button" onClick={() => onChange(undefined)}>
            برداشتن مرجع از سؤال
          </button>
        )}
        <Link
          href={`/workspace/${encodeURIComponent(center)}/questions/references`}
          target="_blank"
          rel="noopener noreferrer"
        >
          مدیریت مرجع‌ها در برگهٔ جدید
        </Link>
      </div>
    </section>
  );
}
