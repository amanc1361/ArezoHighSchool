import type { components } from "../../identity/schema";
import { kinds } from "../formats";
type S = components["schemas"];
export function FormatPreview({
  kind,
  body,
}: {
  kind: S["QuestionKind"];
  body: S["QuestionFormatBody"];
}) {
  const family = kinds[kind].family;
  if (family === "choice")
    return (
      <ol>
        {(body as S["QuestionChoiceBody"]).options.map((o, i) => (
          <li key={o.id}>
            <span>{(i + 1).toLocaleString("fa")}</span>
            <p>{o.text || "متن گزینه"}</p>
          </li>
        ))}
      </ol>
    );
  if (family === "truth")
    return (
      <ol>
        {(body as S["QuestionTruthBody"]).parts.map((p) => (
          <li key={p.id}>
            <div>
              <p>{p.text || "متن گزاره"}</p>
              <small>
                درست / نادرست · {(p.points100 / 100).toLocaleString("fa")} نمره
              </small>
            </div>
          </li>
        ))}
      </ol>
    );
  if (family === "text")
    return (
      <ol>
        {(body as S["QuestionTextBody"]).parts.map((p) => (
          <li key={p.id}>
            <div>
              <p>{p.label || "عنوان جزء"}</p>
              <p>پاسخ: …</p>
              <small>{(p.points100 / 100).toLocaleString("fa")} نمره</small>
            </div>
          </li>
        ))}
      </ol>
    );
  if (family === "written") {
    const b = body as S["QuestionWrittenBody"];
    return (
      <p className="question-help">
        {b.maxCharacters > 0 &&
          `پاسخ متنی تا ${b.maxCharacters.toLocaleString("fa")} نویسه. `}
        {b.maxFiles > 0 && `حداکثر ${b.maxFiles.toLocaleString("fa")} فایل. `}
        ارزیابی توسط دبیر انجام می‌شود.
      </p>
    );
  }
  const b = body as S["QuestionMatchBody"];
  return (
    <div className="question-match-preview">
      <div>
        <h4>عبارت‌ها</h4>
        {b.left.map((p, i) => (
          <p key={p.id}>
            {(i + 1).toLocaleString("fa")} · {p.text || "عبارت"}
          </p>
        ))}
      </div>
      <div>
        <h4>پاسخ‌ها</h4>
        {b.right.map((o, i) => (
          <p key={o.id}>
            {(i + 1).toLocaleString("fa")} · {o.text || "پاسخ"}
          </p>
        ))}
      </div>
    </div>
  );
}
