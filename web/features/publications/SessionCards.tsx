import Link from "next/link";
import { date, clock, type PublishedSession } from "./types";
export function SessionCards({
  items,
  changesRoot,
}: {
  items: PublishedSession[];
  changesRoot?: string;
}) {
  return (
    <div className="published-session-list">
      {items.map((item) => (
        <article
          key={item.id}
          className={
            "published-session " +
            (item.state === "cancelled" ? "is-cancelled" : "")
          }
        >
          <header>
            <strong>{date(item.date)}</strong>
            <bdi>
              {clock(item.startMinute)}–{clock(item.endMinute)}
            </bdi>
            <span className="weekly-badge">
              {item.state === "cancelled" ? "لغوشده" : "منتشرشده"}
            </span>
          </header>
          {item.changeKind && (
            <span className="weekly-badge">
              {item.changeKind === "makeup" ? "جلسهٔ جبرانی" : "جلسهٔ جایگزین"}
            </span>
          )}
          <h3>
            {item.snapshot.offeringTitle} · {item.snapshot.classTitle}
          </h3>
          <div>
            <span>{item.snapshot.instructorTitles.join("، ")}</span>
            <span>{item.snapshot.spaceTitle}</span>
            <span>{item.teachingMinutes.toLocaleString("fa")} دقیقه تدریس</span>
          </div>
          {changesRoot && (
            <Link href={changesRoot + item.id}>اصلاح یا جبرانی این جلسه ←</Link>
          )}
        </article>
      ))}
    </div>
  );
}
