"use client";
import { useState, useEffect } from "react";
import type { components } from "../identity/schema";
import { CatalogPicker } from "../education/CatalogPicker";
import { kinds } from "../questions/formats";
import { normalizeDigits } from "../../lib/locale";
type M = components["schemas"];
const filter = (): M["ExamAssemblyFilter"] => ({
  courseId: "",
  topicId: "",
  skill: "",
  difficulty: "",
  kind: "",
});
export function Assembly({
  center,
  selected,
  plan,
  draft,
  onDraft,
  apply,
  disabled,
}: {
  center: string;
  selected: M["ExamSelection"][];
  plan?: M["ExamSelectionPlan"];
  draft?: M["ExamAssemblyRequest"];
  onDraft: (draft: M["ExamAssemblyRequest"]) => void;
  apply: (q: M["ExamSelection"][], p: M["ExamSelectionPlan"]) => void;
  disabled: boolean;
}) {
  const config: M["ExamAssemblyRequest"] = draft ??
    plan?.request ?? {
      mode: "manual",
      fixed: [],
      quotas: [],
      keepReferences: true,
      seed: "",
    };
  const mode = config.mode,
    quotas = config.quotas,
    keep = config.keepReferences;
  const T = (mode: M["ExamAssemblyRequest"]["mode"]) =>
    onDraft({ ...config, mode });
  const Q = (quotas: M["ExamQuota"][]) => onDraft({ ...config, quotas });
  const K = (keepReferences: boolean) => onDraft({ ...config, keepReferences });
  const [result, R] = useState<M["ExamAssemblyResult"] | null>(null),
    [request, S] = useState<M["ExamAssemblyRequest"] | null>(null),
    [busy, B] = useState(false),
    [error, E] = useState("");
  useEffect(() => {
    R(null);
  }, [selected]);
  function edit(i: number, p: Partial<M["ExamQuota"]>) {
    Q(quotas.map((q, j) => (j === i ? { ...q, ...p } : q)));
    R(null);
  }
  async function generate() {
    B(true);
    E("");
    R(null);
    const r: M["ExamAssemblyRequest"] = {
      mode,
      fixed:
        mode === "random"
          ? []
          : plan?.request.mode === mode
            ? plan.request.fixed
            : selected,
      quotas: mode === "manual" ? [] : quotas,
      keepReferences: keep,
      seed: "",
    };
    try {
      const response = await fetch(
        `/api/centers/${encodeURIComponent(center)}/exams/assemble`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(r),
        },
      );
      if (!response.ok) throw Error((await response.json()).message);
      const data: M["ExamAssemblyResult"] = await response.json();
      R(data);
      S({ ...r, seed: data.seed });
    } catch (e) {
      E((e as Error).message);
    } finally {
      B(false);
    }
  }
  return (
    <section className="exam-section exam-assembly">
      <h2>روش انتخاب و جدول مشخصات</h2>
      <fieldset disabled={disabled || busy}>
        <legend>روش انتخاب سؤال</legend>
        <div className="exam-builder-actions exam-mode-options" role="radiogroup" aria-label="روش انتخاب سؤال">
          {(
            [
              ["manual", "دستی"],
              ["random", "تصادفی"],
              ["mixed", "ترکیبی"],
            ] as const
          ).map(([v, t]) => (
            <label key={v} className={mode === v ? "is-active" : ""}>
              <input
                type="radio"
                name="assemblyMode"
                value={v}
                checked={mode === v}
                onChange={() => {
                  T(v);
                  R(null);
                }}
              />
              <span>{t}</span>
            </label>
          ))}
        </div>
        <p>
          در روش ترکیبی، انتخاب‌های دستی پیش از تخصیص سهمیه رزرو می‌شوند و جزو
          تعداد سهمیه نیستند. برای تغییر سؤال‌های ثابت، انتخاب دستی را اصلاح
          کنید.
        </p>
        <label className="exam-keep-refs">
          <input
            type="checkbox"
            checked={keep}
            onChange={(e) => {
              K(e.target.checked);
              R(null);
            }}
          />
          انتخاب تمام سؤال‌های متصل به یک نسخهٔ مرجع، کنار هم
        </label>
        {mode !== "manual" && (
          <div className="stack exam-quotas">
            {quotas.map((q, i) => (
              <fieldset className="exam-quota" key={q.id}>
                <legend>سهمیهٔ {(i + 1).toLocaleString("fa")}</legend>
                <label>
                  عنوان سهمیه
                  <input
                    name="quotaTitle"
                    maxLength={200}
                    value={q.title}
                    onChange={(e) => edit(i, { title: e.target.value })}
                  />
                </label>
                <label>
                  تعداد سؤال
                  <input
                    name="quotaCount"
                    inputMode="numeric"
                    value={q.count}
                    onChange={(e) =>
                      edit(i, {
                        count: Number(normalizeDigits(e.target.value)),
                      })
                    }
                  />
                </label>
                <CatalogPicker
                  center={center}
                  kind="course"
                  label="درس سهمیه"
                  value={q.filter.courseId}
                  onChange={(v) =>
                    edit(i, {
                      filter: { ...q.filter, courseId: v.id, topicId: "" },
                    })
                  }
                />
                {q.filter.courseId && (
                  <CatalogPicker
                    center={center}
                    kind="topic"
                    label="مبحث سهمیه"
                    value={q.filter.topicId}
                    parentId={q.filter.courseId}
                    onChange={(v) =>
                      edit(i, { filter: { ...q.filter, topicId: v.id } })
                    }
                  />
                )}
                <button
                  type="button"
                  className="exam-secondary"
                  onClick={() =>
                    edit(i, {
                      filter: { ...q.filter, courseId: "", topicId: "" },
                    })
                  }
                >
                  همهٔ درس‌ها و مبحث‌ها
                </button>
                <label>
                  نوع سؤال سهمیه
                  <select
                    name="quotaKind"
                    value={q.filter.kind}
                    onChange={(e) =>
                      edit(i, { filter: { ...q.filter, kind: e.target.value } })
                    }
                  >
                    <option value="">همهٔ انواع</option>
                    {Object.entries(kinds).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  مهارت سهمیه
                  <input
                    name="quotaSkill"
                    value={q.filter.skill}
                    onChange={(e) =>
                      edit(i, {
                        filter: { ...q.filter, skill: e.target.value },
                      })
                    }
                  />
                </label>
                <label>
                  دشواری سهمیه
                  <select
                    name="quotaDifficulty"
                    value={q.filter.difficulty}
                    onChange={(e) =>
                      edit(i, {
                        filter: { ...q.filter, difficulty: e.target.value },
                      })
                    }
                  >
                    <option value="">همه</option>
                    <option value="easy">آسان</option>
                    <option value="medium">متوسط</option>
                    <option value="hard">دشوار</option>
                  </select>
                </label>
                <label>
                  تصویر سهمیه
                  <select
                    name="quotaImage"
                    value={
                      q.filter.hasImage === undefined
                        ? ""
                        : String(q.filter.hasImage)
                    }
                    onChange={(e) =>
                      edit(i, {
                        filter: {
                          ...q.filter,
                          hasImage:
                            e.target.value === ""
                              ? undefined
                              : e.target.value === "true",
                        },
                      })
                    }
                  >
                    <option value="">با تصویر یا بدون تصویر</option>
                    <option value="true">دارای تصویر سؤال یا مرجع</option>
                    <option value="false">بدون تصویر</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    Q(quotas.filter((_, j) => j !== i));
                    R(null);
                  }}
                >
                  حذف سهمیهٔ {(i + 1).toLocaleString("fa")}
                </button>
              </fieldset>
            ))}
            <button
              type="button"
              className="exam-secondary exam-add-quota"
              disabled={quotas.length >= 20}
              onClick={() => {
                Q([
                  ...quotas,
                  {
                    id: crypto.randomUUID(),
                    title: "سهمیهٔ " + (quotas.length + 1).toLocaleString("fa"),
                    count: 5,
                    filter: filter(),
                  },
                ]);
                R(null);
              }}
            >
              افزودن سهمیه
            </button>
          </div>
        )}
        <button type="button" className="exam-primary exam-generate" onClick={generate}>
          {busy ? "در حال تخصیص…" : "محاسبهٔ انتخاب پیشنهادی"}
        </button>
      </fieldset>
      <p role="status">{error}</p>
      {result && (
        <div className="stack" aria-label="نتیجهٔ تخصیص سهمیه">
          <p>
            {result.feasible
              ? "انتخاب پیشنهادی آماده است."
              : result.limited
                ? "محاسبه به سقف جست‌وجو رسید؛ فیلترها را محدودتر کنید. کمبود قطعی اعلام نمی‌شود."
                : "با این سهمیه‌ها و گروه‌های مرجع، انتخاب کامل ممکن نیست."}
          </p>
          <p>
            {result.questions.length.toLocaleString("fa")} سؤال،{" "}
            {(result.points100 / 100).toLocaleString("fa")} نمره،{" "}
            {result.images.toLocaleString("fa")} سؤال تصویری،{" "}
            {result.fixedCount.toLocaleString("fa")} سؤال ثابت
          </p>
          <div className="exam-blueprint-scroll">
            <table>
              <caption>جدول تخصیص هم‌زمان سهمیه‌ها</caption>
              <thead>
                <tr>
                  <th>سهمیه</th>
                  <th>درخواست</th>
                  <th>واجد شرایط</th>
                  <th>تخصیص</th>
                  <th>کمبود</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((v) => (
                  <tr key={v.id}>
                    <th scope="row" data-label="سهمیه">{v.title}</th>
                    <td data-label="درخواست">{v.needed.toLocaleString("fa")}</td>
                    <td data-label="واجد شرایط">{v.available.toLocaleString("fa")}</td>
                    <td data-label="تخصیص">{v.assigned.toLocaleString("fa")}</td>
                    <td data-label="کمبود">{v.missing.toLocaleString("fa")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            کمبودها متعلق به بهترین تخصیص هم‌زمان هستند؛ تعداد واجد شرایط هر
            ردیف می‌تواند با ردیف دیگر هم‌پوشانی داشته باشد.
          </p>
          <button
            type="button"
            className="exam-primary exam-generate"
            disabled={!result.feasible || disabled || busy}
            onClick={() => {
              if (request) apply(result.questions, { request });
            }}
          >
            اعمال انتخاب پیشنهادی
          </button>
        </div>
      )}
    </section>
  );
}
