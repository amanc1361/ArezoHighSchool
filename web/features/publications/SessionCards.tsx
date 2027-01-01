import Link from "next/link";
import { date, clock, type PublishedSession } from "./types";
import styles from "./published-detail.module.css";
export function SessionCards({
  items,
  changesRoot,
  attendanceRoot,
}: {
  items: PublishedSession[];
  changesRoot?: string;
  attendanceRoot?: string;
}) {
  if (!items.length)
    return (
      <p className={styles.empty}>
        جلسه‌ای برای نمایش در این انتخاب وجود ندارد.
      </p>
    );
  return (
    <ul className={styles.sessions} role="list" aria-label="جلسات منتشرشده">
      {items.map((item) => (
        <li
          key={item.id}
          className={`${styles.session} m2-agenda-session ${item.state === "cancelled" ? styles.cancelled : ""} ${!changesRoot ? styles.readonly : ""}`}
        >
          <div className={`${styles.time} m2-agenda-time`}>
            <time dateTime={item.date}>{date(item.date)}</time>
            <bdi>
              {clock(item.startMinute)}–{clock(item.endMinute)}
            </bdi>
          </div>
          <div className={`${styles.lesson} m2-agenda-lesson`}>
            <h3>{item.snapshot.offeringTitle}</h3>
            <p>
              {item.snapshot.classTitle} ·{" "}
              {item.teachingMinutes.toLocaleString("fa")} دقیقه تدریس
            </p>
          </div>
          <div className={`${styles.meta} m2-agenda-meta`}>
            <span>{item.snapshot.instructorTitles.join("، ")}</span>
            <small>{item.snapshot.spaceTitle}</small>
          </div>
          <div className={`${styles.actions} m2-agenda-actions`}>
            <span className={`${styles.state} m2-agenda-state`}>
              {item.state === "cancelled" ? "لغوشده" : "برقرار"}
            </span>
            {item.changeKind && (
              <span className={styles.change}>
                {item.changeKind === "makeup" ? "جلسهٔ جبرانی" : "جلسهٔ جایگزین"}
              </span>
            )}
            {attendanceRoot && item.state !== "cancelled" && <Link href={attendanceRoot + item.id}>دفتر این جلسه</Link>}
            {changesRoot && (
              <Link
                href={changesRoot + item.id}
                aria-label={
                  "اصلاح یا جبرانی " +
                  item.snapshot.offeringTitle +
                  "، " +
                  item.snapshot.classTitle +
                  "، " +
                  date(item.date) +
                  "، " +
                  clock(item.startMinute)
                }
              >
                اصلاح یا جبرانی ←
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
