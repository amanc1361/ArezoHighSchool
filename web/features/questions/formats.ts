import type { components } from "../identity/schema";
import { normalizeDigits } from "../../lib/locale";
type S = components["schemas"];
export type Kind = S["QuestionKind"];
export const kinds: Record<
  Kind,
  {
    label: string;
    family: "choice" | "truth" | "text" | "written" | "matching";
  }
> = {
  single_choice: { label: "تک‌گزینه‌ای", family: "choice" },
  multiple_choice: { label: "چندپاسخی", family: "choice" },
  true_false: { label: "درست / نادرست", family: "truth" },
  true_false_set: { label: "درست / نادرست چندگزاره‌ای", family: "truth" },
  fill_blanks: { label: "جای خالی چندقسمتی", family: "text" },
  short_answer: { label: "پاسخ کوتاه", family: "text" },
  essay: { label: "تشریحی متنی", family: "written" },
  file: { label: "پاسخ فایل‌دار", family: "written" },
  artwork: { label: "اثر هنری", family: "written" },
  matching: { label: "تطبیقی", family: "matching" },
};
export type Option = S["QuestionFormatOption"];
export type Part = {
  id: string;
  text: string;
  points: string;
  truth: string;
  accepted: string;
  match: string;
};
export type Criterion = {
  id: string;
  title: string;
  points: string;
  guide: string;
};
export type Draft = {
  kind: Kind;
  options: Option[];
  correct: string[];
  fixedOrder: boolean;
  parts: Part[];
  criteria: Criterion[];
  modelResponse: string;
  maxCharacters: string;
  maxFiles: string;
};
export function cents(value: string) {
  const normalized = normalizeDigits(value).trim().replace("٫", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized))
    throw Error(
      "بارم را با ارقام فارسی یا لاتین و حداکثر دو رقم اعشار وارد کنید.",
    );
  const n = Math.round(Number(normalized) * 100);
  if (n < 1 || n > 100000)
    throw Error("بارم باید بیشتر از صفر و حداکثر ۱۰۰۰ باشد.");
  return n;
}
function whole(value: string, min: number, max: number) {
  const v = normalizeDigits(value).trim();
  if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > max)
    throw Error(
      `سقف پاسخ را بین ${min.toLocaleString("fa")} و ${max.toLocaleString("fa")} وارد کنید.`,
    );
  return Number(v);
}
export function newPart(id: string, points = "0.5"): Part {
  return { id, text: "", points, truth: "", accepted: "", match: "" };
}
export function defaults(kind: Kind, points100 = 100): Draft {
  const count = ["true_false", "short_answer"].includes(kind) ? 1 : 2;
  return {
    kind,
    options: Array.from({ length: 4 }, (_, i) => ({
      id: `option-${i + 1}`,
      text: "",
    })),
    correct: [],
    fixedOrder: false,
    parts: Array.from({ length: count }, (_, i) =>
      newPart(
        `part-${i + 1}`,
        String(
          (i === count - 1
            ? points100 - Math.floor(points100 / count) * i
            : Math.floor(points100 / count)) / 100,
        ),
      ),
    ),
    criteria: [
      {
        id: "criterion-1",
        title: "",
        points: String(points100 / 100),
        guide: "",
      },
    ],
    modelResponse: "",
    maxCharacters: kind === "essay" ? "20000" : "2000",
    maxFiles: kind === "essay" ? "0" : "5",
  };
}
export function fromVersion(
  content: S["QuestionContent"],
  key?: number,
  structured?: S["QuestionStructuredKey"],
): Draft {
  const d = defaults(content.kind || "single_choice", content.points100);
  if (!content.kind || !content.body) {
    d.options = content.choices.map((text, i) => ({
      id: `option-${i + 1}`,
      text,
    }));
    d.correct = key === undefined ? [] : [d.options[key]?.id].filter(Boolean);
    d.fixedOrder = content.fixedOptions;
    return d;
  }
  const family = kinds[d.kind].family;
  if (family === "choice") {
    const b = content.body as S["QuestionChoiceBody"],
      k = structured as S["QuestionChoiceKey"] | undefined;
    d.options = b.options;
    d.fixedOrder = b.fixedOrder;
    d.correct = k?.correct || [];
  } else if (family === "truth") {
    const b = content.body as S["QuestionTruthBody"],
      k = structured as S["QuestionTruthKey"] | undefined;
    d.parts = b.parts.map((p) => ({
      ...newPart(p.id, String(p.points100 / 100)),
      text: p.text,
      truth: k?.correct[p.id] === undefined ? "" : String(k.correct[p.id]),
    }));
  } else if (family === "text") {
    const b = content.body as S["QuestionTextBody"],
      k = structured as S["QuestionTextKey"] | undefined;
    d.parts = b.parts.map((p) => ({
      ...newPart(p.id, String(p.points100 / 100)),
      text: p.label,
      accepted: (k?.accepted[p.id] || []).join("\n"),
    }));
  } else if (family === "written") {
    const b = content.body as S["QuestionWrittenBody"],
      k = structured as S["QuestionWrittenKey"] | undefined;
    d.maxCharacters = String(b.maxCharacters);
    d.maxFiles = String(b.maxFiles);
    d.modelResponse = k?.modelResponse || "";
    d.criteria = (k?.criteria || []).map((p) => ({
      ...p,
      points: String(p.points100 / 100),
    }));
  } else {
    const b = content.body as S["QuestionMatchBody"],
      k = structured as S["QuestionMatchKey"] | undefined;
    d.options = b.right;
    d.parts = b.left.map((p) => ({
      ...newPart(p.id, String(p.points100 / 100)),
      text: p.text,
      match: k?.pairs[p.id] || "",
    }));
  }
  return d;
}
export function encode(
  d: Draft,
  total: number,
): { body: S["QuestionFormatBody"]; key: S["QuestionStructuredKey"] } {
  const family = kinds[d.kind].family;
  if (family === "choice") {
    if (
      !d.correct.length ||
      (d.kind === "single_choice" && d.correct.length !== 1)
    )
      throw Error("پاسخ صحیح را صریحاً انتخاب کنید.");
    return {
      body: { options: d.options, fixedOrder: d.fixedOrder },
      key: { correct: d.correct },
    };
  }
  const parts =
    family === "written"
      ? []
      : d.parts.map((p) => ({
          id: p.id,
          text: p.text,
          points100: cents(p.points),
        }));
  const criteria =
    family === "written"
      ? d.criteria.map((p) => ({
          id: p.id,
          title: p.title,
          points100: cents(p.points),
          guide: p.guide,
        }))
      : [];
  const sum = (family === "written" ? criteria : parts).reduce(
    (n, p) => n + p.points100,
    0,
  );
  if (sum !== total)
    throw Error(
      "جمع بارم اجزا یا معیارهای روبریک باید دقیقاً برابر بارم کل سؤال باشد.",
    );
  if (family === "truth") {
    if (d.parts.some((p) => !["true", "false"].includes(p.truth)))
      throw Error("کلید درست یا نادرست را برای همهٔ گزاره‌ها انتخاب کنید.");
    return {
      body: { parts },
      key: {
        correct: Object.fromEntries(
          d.parts.map((p) => [p.id, p.truth === "true"]),
        ),
      },
    };
  }
  if (family === "text") {
    const accepted = Object.fromEntries(
      d.parts.map((p) => [
        p.id,
        p.accepted
          .split("\n")
          .map((v) => v.trim())
          .filter(Boolean),
      ]),
    );
    if (Object.values(accepted).some((v) => !v.length))
      throw Error("برای هر جزء حداقل یک پاسخ پذیرفته‌شده بنویسید.");
    return {
      body: {
        parts: parts.map((p) => ({
          id: p.id,
          label: p.text,
          points100: p.points100,
        })),
      },
      key: { accepted },
    };
  }
  if (family === "written")
    return {
      body: {
        maxCharacters: whole(
          d.maxCharacters,
          d.kind === "essay" ? 1 : 0,
          100000,
        ),
        maxFiles: d.kind === "essay" ? 0 : whole(d.maxFiles, 1, 5),
      },
      key: { modelResponse: d.modelResponse, criteria },
    };
  if (
    d.parts.some((p) => !p.match) ||
    new Set(d.parts.map((p) => p.match)).size !== d.parts.length
  )
    throw Error("برای هر عبارت یک پاسخ متفاوت از ستون مقابل انتخاب کنید.");
  return {
    body: { left: parts, right: d.options },
    key: { pairs: Object.fromEntries(d.parts.map((p) => [p.id, p.match])) },
  };
}

// A preview never receives the private draft key. Incomplete authoring fields
// remain visible without running submit-time validation.
export function previewBody(d: Draft): S["QuestionFormatBody"] {
  const family = kinds[d.kind].family;
  const points = (v: string) => {
    try {
      return cents(v);
    } catch {
      return 0;
    }
  };
  if (family === "choice")
    return { options: d.options, fixedOrder: d.fixedOrder };
  if (family === "truth")
    return {
      parts: d.parts.map((p) => ({
        id: p.id,
        text: p.text,
        points100: points(p.points),
      })),
    };
  if (family === "text")
    return {
      parts: d.parts.map((p) => ({
        id: p.id,
        label: p.text,
        points100: points(p.points),
      })),
    };
  if (family === "written")
    return {
      maxCharacters: Number(normalizeDigits(d.maxCharacters)) || 0,
      maxFiles:
        d.kind === "essay" ? 0 : Number(normalizeDigits(d.maxFiles)) || 0,
    };
  return {
    left: d.parts.map((p) => ({
      id: p.id,
      text: p.text,
      points100: points(p.points),
    })),
    right: d.options,
  };
}
