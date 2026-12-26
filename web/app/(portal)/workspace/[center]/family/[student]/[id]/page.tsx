import Link from "next/link";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { familyData } from "../../../../../../../features/guardians/server";
import {
  date,
  type FamilyRecord,
} from "../../../../../../../features/guardians/types";
import "../../../guardians/guardians.css";
export default async function ChildEducation({
  params,
}: {
  params: Promise<{ center: string; student: string; id: string }>;
}) {
  const { center, student, id } = await params,
    root = `/workspace/${encodeURIComponent(center)}/family/${encodeURIComponent(student)}`,
    data = await familyData<FamilyRecord>(
      center,
      "/" +
        encodeURIComponent(student) +
        "/enrollments/" +
        encodeURIComponent(id),
    );
  if (!data)
    return (
      <div className="planning-empty">
        <h2>این پرونده در دسترس شما نیست</h2>
        <p>ارتباط، بازهٔ زمانی یا اختیار مشاهده ممکن است تغییر کرده باشد.</p>
        <Link prefetch={false} href={root}>
          بازگشت به سال‌های تحصیلی فرزند
        </Link>
      </div>
    );
  return (
    <section className="planning-page">
      <PageHeader
        title={data.name}
        description={data.annual.yearTitle}
        back={{ href: root, label: center === "academy" ? "دوره‌های فرزند" : "سال‌های تحصیلی فرزند" }}
      />
      <div className="family-scope-note">
        <strong>{center === "academy" ? "بازهٔ قابل مشاهده در این دوره" : "بازهٔ قابل مشاهده در این سال"}</strong>
        <p>
          {date(data.annual.startsOn)} تا {date(data.annual.endsOn)}
        </p>
      </div>
      {data.scopes.enrollment && data.education && (
        <section className="family-section">
          <div className="guardian-section-heading">
            <h2>{center === "academy" ? "پروندهٔ دوره" : "پروندهٔ تحصیلی"}</h2>
            <span>{data.annual.yearTitle}</span>
          </div>
          <dl className="family-education">
            <div>
              <dt>{center === "academy" ? "حوزهٔ آموزشی" : "رشتهٔ تحصیلی"}</dt>
              <dd>{data.education.trackTitle}</dd>
            </div>
            <div>
              <dt>{center === "academy" ? "نوع شرکت‌کننده" : "پایهٔ تحصیلی"}</dt>
              <dd>{data.education.gradeTitle}</dd>
            </div>
          </dl>
        </section>
      )}
      {data.scopes.classes && (
        <section className="family-section">
          <div className="guardian-section-heading">
            <h2>کلاس‌های فرزند</h2>
            <span>
              {data.classes.length.toLocaleString("fa")} عضویت قابل مشاهده
            </span>
          </div>
          {data.classes.length ? (
            <div className="family-activities">
              {data.classes.map((item, i) => (
                <article key={i}>
                  <h3>{item.title}</h3>
                  <p>
                    {date(item.startsOn)} تا {date(item.endsOn)}
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <p className="family-empty-section">
              عضویت کلاسی در این محدوده ثبت نشده است.
            </p>
          )}
        </section>
      )}
      {data.scopes.units && (
        <section className="family-section">
          <div className="guardian-section-heading">
            <h2>درس‌های انتخاب‌شده</h2>
            <span>
              {data.units.length.toLocaleString("fa")} درس قابل مشاهده
            </span>
          </div>
          {data.units.length ? (
            <div className="family-activities">
              {data.units.map((item, i) => (
                <article key={i}>
                  <h3>{item.title}</h3>
                  <p>
                    {date(item.startsOn)} تا {date(item.endsOn)}
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <p className="family-empty-section">
              درسی در این محدوده ثبت نشده است.
            </p>
          )}
        </section>
      )}
    </section>
  );
}
