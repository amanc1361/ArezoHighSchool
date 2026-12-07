import { weekdays, clock, type BellInput } from "./types";
export function BellPreview({
  value,
  shiftId,
}: {
  value: BellInput;
  shiftId: string;
}) {
  const shift = value.shifts.find((s) => s.id === shiftId);
  return (
    <section className="bell-preview" aria-label="پیش‌نمایش ساعت‌بندی هفتگی">
      <div className="bell-section-title">
        <div>
          <span className="bell-eyebrow">پیش‌نمایش زنده</span>
          <h2>{shift?.title || "ساعت‌بندی هفتگی"}</h2>
        </div>
        <span className="bell-status">الگوی زنگ‌ها</span>
      </div>
      <p>
        این جدول فقط ساعت‌بندی است؛ تخصیص درس و دبیر در میزکار برنامهٔ هفتگی
        انجام خواهد شد.
      </p>
      <div className="bell-week">
        {weekdays.map((day) => {
          const slots = value.slots
            .filter((s) => s.shiftId === shiftId && s.weekday === day.id)
            .sort((a, b) => a.startMinute - b.startMinute);
          const minutes = slots
            .filter((s) => s.kind === "teaching")
            .reduce((n, s) => n + Math.max(0, s.endMinute - s.startMinute), 0);
          return (
            <article key={day.id}>
              <header>
                <strong>{day.title}</strong>
                <small>
                  {slots.length
                    ? minutes.toLocaleString("fa") + " دقیقه تدریس"
                    : "تعطیل / بدون زنگ"}
                </small>
              </header>
              {slots.map((s) => (
                <div
                  key={s.id}
                  className={
                    "bell-preview-slot " +
                    (s.kind === "break" ? "bell-break" : "")
                  }
                >
                  <strong>{s.title || "بدون عنوان"}</strong>
                  <bdi>
                    {s.startMinute >= 0 ? clock(s.startMinute) : "—"} –{" "}
                    {s.endMinute >= 0 ? clock(s.endMinute) : "—"}
                  </bdi>
                  <small>
                    {s.kind === "break"
                      ? "استراحت"
                      : Math.max(0, s.endMinute - s.startMinute).toLocaleString(
                          "fa",
                        ) + " دقیقه"}
                  </small>
                </div>
              ))}
            </article>
          );
        })}
      </div>
    </section>
  );
}
