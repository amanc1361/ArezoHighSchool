import type { components } from "../identity/schema";
import { QuestionPreview } from "../questions/Preview";
type S = components["schemas"];
export function ReviewAnswer({
  task,
  files,
  center,
  api,
}: {
  task: S["MarkingTask"];
  files: S["MarkingFile"][];
  center: string;
  api: string;
}) {
  const q = task.question,
    a = (task.answer ?? {}) as {
      text?: string;
      selected?: string[];
      values?: Record<string, string | boolean>;
      pairs?: Record<string, string>;
    };
  let rows: { label: string; value: string }[] = [];
  if (q.kind === "single_choice" || q.kind === "multiple_choice") {
    const options = (q.body as S["QuestionChoiceBody"]).options;
    rows = [
      {
        label: "گزینه‌های انتخاب‌شده",
        value:
          options
            .filter((o) => a.selected?.includes(o.id))
            .map((o) => o.text)
            .join("، ") || "بدون پاسخ",
      },
    ];
  } else if (q.kind === "true_false" || q.kind === "true_false_set")
    rows = (q.body as S["QuestionTruthBody"]).parts.map((p) => ({
      label: p.text,
      value:
        a.values?.[p.id] === true
          ? "درست"
          : a.values?.[p.id] === false
            ? "نادرست"
            : "بدون پاسخ",
    }));
  else if (q.kind === "fill_blanks" || q.kind === "short_answer")
    rows = (q.body as S["QuestionTextBody"]).parts.map((p) => ({
      label: p.label,
      value: String(a.values?.[p.id] ?? "") || "بدون پاسخ",
    }));
  else if (q.kind === "matching") {
    const b = q.body as S["QuestionMatchBody"];
    rows = b.left.map((p) => ({
      label: p.text,
      value: b.right.find((o) => o.id === a.pairs?.[p.id])?.text ?? "بدون پاسخ",
    }));
  } else
    rows = [{ label: "پاسخ متنی", value: a.text || "پاسخ متنی ثبت نشده است." }];
  return (
    <section className="stack">
      <h2>پاسخ و صورت سؤال</h2>
      <QuestionPreview
        content={q}
        center={center}
        imageBase={api + "/images/"}
      />
      <h3>پاسخ هنرجو</h3>
      <dl className="review-answer">
        {rows.map((r, i) => (
          <div key={i}>
            <dt>{r.label}</dt>
            <dd className="marking-prose">{r.value}</dd>
          </div>
        ))}
      </dl>
      {files.map((f) => (
        <a key={f.id} href={api + "/files/" + f.id} download>
          دریافت {f.name}
        </a>
      ))}
      {task.rubric.modelResponse && (
        <details>
          <summary>پاسخ نمونهٔ خصوصی</summary>
          <p className="marking-prose">{task.rubric.modelResponse}</p>
        </details>
      )}
    </section>
  );
}
