import { date, type Event, type Profile } from "./types";
type Audit = {
  before?: Profile;
  after?: Profile;
  command?: {
    value?: {
      classId?: string;
      offeringId?: string;
      startsOn?: string;
      endsOn?: string;
      effectiveOn?: string;
      reason?: string;
    };
  };
  title?: string;
};
export function EventDetail({ event }: { event: Event }) {
  const data = event.payload as Audit,
    value = data.command?.value,
    after = data.after;
  if (!value) return data.title ? <p>{data.title}</p> : null;
  if (event.action === "transfer")
    return (
      <p>
        انتقال به{" "}
        {after?.classes.find(
          (m) =>
            m.classId === value.classId && m.startsOn === value.effectiveOn,
        )?.title || "کلاس مقصد"}
        {value.effectiveOn && <> از {date(value.effectiveOn)}</>}
        {value.reason && <> · {value.reason}</>}
      </p>
    );
  if (event.action === "placement")
    return (
      <p>
        {after?.classes.find((m) => m.classId === value.classId)?.title}
        {value.startsOn && <> · {date(value.startsOn)}</>}
        {value.endsOn && <> تا {date(value.endsOn)}</>}
      </p>
    );
  if (event.action === "selection")
    return (
      <p>
        {after?.units.find((u) => u.offeringId === value.offeringId)?.title}
        {value.startsOn && <> · {date(value.startsOn)}</>}
        {value.endsOn && <> تا {date(value.endsOn)}</>}
      </p>
    );
  return (
    <p>
      {after?.trackTitle} · {after?.gradeTitle}
    </p>
  );
}
