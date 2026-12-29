"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../notifications/types";
import { NavIcon } from "./NavIcon";

type Overview = {
  activeCourses: number;
  trainees: number;
  sessionsThisWeek: number;
  outstanding: number;
  collected: number;
  credits: number;
};

const fa = (n: number) => n.toLocaleString("fa-IR");
const money = (rial: number) => fa(Math.round(rial / 10)) + " تومان";

/**
 * Mahour (academy) dashboard cards: courses, trainees, this week's
 * sessions and outstanding tuition — the academy counterpart of the
 * school's "today" panel. Rendered only for users who can open the
 * Mahour courses section.
 */
export function AcademyOverview() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    api<Overview>("/api/centers/academy/academy/overview")
      .then((data) => alive && setOverview(data))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  const cards = [
    { icon: "education", label: "دوره‌های فعال", value: overview && fa(overview.activeCourses) },
    { icon: "students", label: "کارآموزان", value: overview && fa(overview.trainees) },
    { icon: "calendar", label: "جلسات این هفته", value: overview && fa(overview.sessionsThisWeek) },
    { icon: "card", label: "شهریهٔ مانده", value: overview && money(overview.outstanding) },
  ];
  return (
    <section className="mahour-overview" aria-labelledby="mahour-overview-title">
      <div className="mahour-overview-head">
        <img src="/assets/brands/mahour-symbol.svg" alt="" />
        <div>
          <h2 id="mahour-overview-title">آموزشگاه ماهور در یک نگاه</h2>
          <p>دوره‌ها، کارآموزان، جلسات و شهریهٔ آموزشگاه</p>
        </div>
        <Link className="button" href="/workspace/academy/academy">
          دوره‌ها و ثبت‌نام ماهور<span aria-hidden>←</span>
        </Link>
      </div>
      {failed ? (
        <p role="alert">
          آمار آموزشگاه دریافت نشد.{" "}
          <Link href="/workspace/academy/academy">باز کردن دوره‌های ماهور</Link>
        </p>
      ) : (
        <div className="mahour-cards">
          {cards.map((card) => (
            <Link className="mahour-card" href="/workspace/academy/academy" key={card.label}>
              <i aria-hidden>
                <NavIcon name={card.icon} />
              </i>
              <strong>{card.value || "…"}</strong>
              <span>{card.label}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
