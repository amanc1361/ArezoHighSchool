import Link from "next/link";
import { DeleteButton } from "../deletion/DeleteButton";
import { RecordActions } from "../deletion/RecordActions";
import { date, type Record } from "./types";
import styles from "./plan-directory.module.css";

export function PlanList({
  plans,
  root,
  center,
  manage,
}: {
  plans: Record[];
  root: string;
  center: string;
  manage: boolean;
}) {
  return (
    <ul className={styles.plans} role="list" aria-label="طرح‌های هفتگی">
      {plans.map((plan) => (
        <li key={plan.id}>
          <article className={styles.row} aria-labelledby={`plan-${plan.id}`}>
            <div className={styles.identity}>
              <h3 id={`plan-${plan.id}`}>
                <Link href={root + "/" + plan.id}>{plan.title}</Link>
              </h3>
              <div className={styles.state}>
                <span
                  className={`${styles.badge} ${!plan.active ? styles.inactive : ""}`}
                >
                  {plan.active ? "فعال" : "غیرفعال"}
                </span>
                <span>نسخهٔ طرح {plan.revision.toLocaleString("fa")}</span>
              </div>
            </div>
            <dl className={styles.schedule}>
              <dt>ساعت‌بندی مدرسه</dt>
              <dd>
                <strong>{plan.pattern.title}</strong>
                <span className={styles.range}>
                  <time dateTime={plan.pattern.startsOn}>
                    {date(plan.pattern.startsOn)}
                  </time>
                  <span>تا</span>
                  <time dateTime={plan.pattern.endsOn}>
                    {date(plan.pattern.endsOn)}
                  </time>
                </span>
              </dd>
            </dl>
            <dl className={styles.contents}>
              <dt>محتوای طرح</dt>
              <dd>
                <span>{plan.classIds.length.toLocaleString("fa")} کلاس</span>
                <span>
                  {plan.entries.length.toLocaleString("fa")} جلسهٔ هفتگی
                </span>
              </dd>
            </dl>
            <div
              className={styles.actions}
              role="group"
              aria-label={"عملیات " + plan.title}
            >
              <Link
                className="button secondary"
                href={root + "/" + plan.id}
                aria-label={
                  (manage ? "بازکردن میزکار " : "مشاهدهٔ جدول ") + plan.title
                }
              >
                {manage ? "بازکردن میزکار" : "مشاهدهٔ جدول"}
                <span aria-hidden="true">←</span>
              </Link>
              <RecordActions>
                <DeleteButton
                  center={center}
                  resource="weekly-plans"
                  recordKey={plan.id}
                />
              </RecordActions>
            </div>
          </article>
        </li>
      ))}
    </ul>
  );
}
