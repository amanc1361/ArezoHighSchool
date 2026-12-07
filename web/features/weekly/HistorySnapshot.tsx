import { slotWindow, weekdays, clock, type Record, type Choice } from "./types";
export function HistorySnapshot({
  value,
  choices,
}: {
  value: Record;
  choices: Choice[];
}) {
  const title = (id: string, fallback: string) =>
    choices.find((x) => x.id === id)?.title || fallback;
  return (
    <div className="weekly-history-snapshot">
      <p>
        {value.title} · نسخهٔ {value.revision.toLocaleString("fa")} ·{" "}
        {value.active ? "فعال" : "غیرفعال"}
      </p>
      <p>
        {value.pattern.title} · ساعت‌بندی نسخهٔ{" "}
        {value.pattern.revision.toLocaleString("fa")}
      </p>
      {value.entries.length ? (
        <ul>
          {value.entries.map((entry) => {
            const w = slotWindow(entry, value.pattern);
            return (
              <li key={entry.id}>
                <strong>
                  {title(entry.classId, "کلاس قبلی")} ·{" "}
                  {title(entry.offeringId, "ارائهٔ قبلی")}
                </strong>
                <span>
                  {weekdays.find((d) => d.id === w.day)?.title} ·{" "}
                  <bdi>
                    {clock(w.start)}–{clock(w.end)}
                  </bdi>{" "}
                  · {w.minutes.toLocaleString("fa")} دقیقه
                </span>
                <span>
                  {entry.instructorIds
                    .map((id) => title(id, "دبیر قبلی"))
                    .join("، ")}{" "}
                  · {title(entry.spaceId, "فضای قبلی")}
                </span>
                {entry.note && <p>{entry.note}</p>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>جدول بدون جلسه</p>
      )}
      {value.goals.length > 0 && (
        <div>
          <h4>هدف‌های هفتگی ثبت‌شده</h4>
          {value.goals.map((g) => (
            <p key={g.offeringId}>
              {title(g.offeringId, "ارائهٔ قبلی")}:{" "}
              {g.minutes.toLocaleString("fa")} دقیقه
            </p>
          ))}
        </div>
      )}
      <p className="weekly-hint">
        عنوان مراجع از تعریف‌های موجود خوانده می‌شود؛ زمان و تخصیص‌ها مربوط به
        همین نسخه‌اند.
      </p>
    </div>
  );
}
