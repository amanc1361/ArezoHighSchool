import type { Year } from "./types";
import { YearAction } from "./RecordActions";
import { DeleteButton } from "../deletion/DeleteButton";
import styles from "./year-list.module.css";

function DateRange({ start, end }: { start: string; end: string }) {
  const format = (value: string) =>
    new Date(value + "T12:00:00Z").toLocaleDateString("fa-IR", {
      timeZone: "UTC",
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  return (
    <span className={styles.range}>
      <time dateTime={start}>{format(start)}</time>
      <span className={styles.until}>تا</span>
      <time dateTime={end}>{format(end)}</time>
    </span>
  );
}

export function YearList({
  years,
  center,
  manage,
}: {
  years: Year[];
  center: string;
  manage: boolean;
}) {
  return (
    <div className={styles.list}>
      {years.map((year) => (
        <article
          className={styles.year}
          key={year.id}
          aria-labelledby={`year-${year.id}`}
        >
          <div className={styles.summary}>
            <div className={styles.identity}>
              <span className={styles.icon} aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <rect x="3" y="5" width="18" height="16" rx="3" />
                  <path d="M7 3v4m10-4v4M3 11h18m-14 4h3m4 0h3m-10 3h3" />
                </svg>
              </span>
              <div>
                <h3 id={`year-${year.id}`}>{year.title}</h3>
                <DateRange start={year.startsOn} end={year.endsOn} />
              </div>
            </div>
            <dl className={styles.metadata}>
              <div>
                <dt>ساعت آموزشی</dt>
                <dd>{year.unitMinutes.toLocaleString("fa")} دقیقه</dd>
              </div>
              <div>
                <dt>دوره‌ها</dt>
                <dd>{year.periods.length.toLocaleString("fa")} دوره</dd>
              </div>
            </dl>
            <span
              className={`${styles.status} ${!year.active ? styles.inactive : ""}`}
            >
              <span aria-hidden="true">●</span>{" "}
              {year.active ? "فعال" : "غیرفعال"}
            </span>
            {manage && (
              <div className={styles.actions}>
                <YearAction center={center} initial={year} />
              </div>
            )}
          </div>
          <div className={styles.periods}>
            <span className={styles.periodLabel}>دوره‌های این سال</span>
            {year.periods.length ? (
              <ul>
                {year.periods.map((period) => (
                  <li key={period.id}>
                    <span className={styles.periodTitle}>{period.title}</span>
                    <DateRange start={period.startsOn} end={period.endsOn} />
                    {manage && (
                      <span className={styles.periodAction}>
                        <DeleteButton
                          center={center}
                          resource="periods"
                          recordKey={period.id}
                        />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.empty}>
                هنوز دوره‌ای تعریف نشده است.
                {manage && " از ویرایش سال، دوره اضافه کنید."}
              </p>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
