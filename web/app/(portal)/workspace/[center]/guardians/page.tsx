import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { SectionHeader } from "../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import Link from "next/link";
import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { PlanningCell } from "../../../../../features/planning/PlanningCell";
import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import { LinkAction } from "../../../../../features/guardians/LinkAction";
import { ScopeBadges } from "../../../../../features/guardians/ScopeBadges";
import { guardianData } from "../../../../../features/guardians/server";
import {
  date,
  statuses,
  type Link as GuardianLink,
  type Settings,
  type Page,
  type Choice,
} from "../../../../../features/guardians/types";
import "./guardians.css";
export default async function GuardianDirectory({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ q?: string; student?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w?.grants.some((g) => g === "guardians.view" || g === "guardians.manage")
  )
    return <p>اختیار مشاهدهٔ ارتباط اولیا را ندارید.</p>;
  const root = `/workspace/${encodeURIComponent(center)}/guardians`,
    manage = w.grants.includes("guardians.manage"),
    data = await guardianData<Page<GuardianLink>>(
      center,
      "/links?" +
        new URLSearchParams({
          q: q.q || "",
          student: q.student || "",
          page: q.page || "1",
        }),
    ),
    settings = await guardianData<Settings>(center, "/context"),
    options =
      q.student && manage
        ? await guardianData<Page<Choice>>(
            center,
            "/options?kind=students&student=" + encodeURIComponent(q.student),
          )
        : null,
    student = options?.items.find((s) => s.id === q.student),
    pages = Math.max(1, Math.ceil((data?.total || 0) / 20)),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({
        q: q.q || "",
        student: q.student || "",
        page: String(page),
      });
  return (
    <section className="planning-page">
      <PageHeader
        title="اولیا و دسترسی خانواده"
        description="ارتباط چند ولی و چند فرزند با محدودهٔ زمانی و اختیار مشخص"
      />
      <SectionHeader
        title={
          <>
            {student ? "اولیای " + student.title : "مدیریت ارتباط‌های خانواده"}
          </>
        }
        description={
          <>
            هر ارتباط مستقل است؛ لغو دسترسی یک ولی، ارتباط سایر اولیا یا فرزندان
            او را تغییر نمی‌دهد.
          </>
        }
        count={data?.total}
      />
      <ListPanel>
        <ListToolbar
          actions={
            <>
              {manage && settings && (
                <LinkAction
                  center={center}
                  settings={settings}
                  student={student}
                />
              )}
            </>
          }
        >
          <form role="search">
            <input type="hidden" name="student" value={q.student || ""} />
            <label htmlFor="guardian-search">جست‌وجوی ارتباط</label>
            <div>
              <input
                id="guardian-search"
                name="q"
                defaultValue={q.q || ""}
                placeholder="نام، نام کاربری یا موبایل ولی و هنرجو"
                maxLength={100}
              />
              <button>جست‌وجو</button>
            </div>
          </form>
        </ListToolbar>
        {q.student && (
          <div className="guardian-filter">
            <span>
              ارتباط‌های هنرجو: <bdi>{student?.title || q.student}</bdi>
            </span>
            <Link href={root}>نمایش همهٔ هنرجویان</Link>
          </div>
        )}
        {data?.items.length ? (
          <div className="planning-table">
            <table>
              <thead>
                <tr>
                  <th>هنرجو</th>
                  <th>ولی و نسبت</th>
                  <th>بازهٔ ارتباط</th>
                  <th>بخش‌های قابل مشاهده</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((link) => (
                  <tr key={link.id}>
                    <PlanningCell label="هنرجو">
                      <strong>{link.studentName}</strong>
                      <small>
                        <bdi>{link.student}</bdi>
                      </small>
                    </PlanningCell>
                    <PlanningCell label="ولی و نسبت">
                      <strong>{link.guardianName}</strong>
                      <small>
                        {link.kindTitle} · <bdi>{link.guardian}</bdi>
                      </small>
                    </PlanningCell>
                    <PlanningCell label="بازهٔ ارتباط">
                      {date(link.startsOn)}
                      <small>تا {date(link.endsOn)}</small>
                    </PlanningCell>
                    <PlanningCell label="بخش‌های قابل مشاهده">
                      <ScopeBadges scopes={link.scopes} />
                    </PlanningCell>
                    <PlanningCell label="وضعیت">
                      <span
                        className={
                          "guardian-status " +
                          (link.status === "active" ? "enabled" : "")
                        }
                      >
                        {statuses[link.status]}
                      </span>
                    </PlanningCell>
                    <PlanningCell label="عملیات">
                      <RecordActions>
                        <Link href={root + "/" + link.id}>جزئیات و دسترسی</Link>
                        <DeleteButton
                          center={center}
                          resource="guardian-links"
                          recordKey={link.id}
                        />
                      </RecordActions>
                    </PlanningCell>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="planning-empty">
            <span aria-hidden>◇</span>
            <h3>
              {q.q
                ? "ارتباطی با این مشخصات پیدا نشد"
                : "هنوز ارتباطی ثبت نشده است"}
            </h3>
            <p>برای شروع، حساب فعال ولی و هنرجو را به هم متصل کنید.</p>
            {w.grants.includes("members.invite") && (
              <Link
                href={
                  "/workspace/" +
                  encodeURIComponent(center) +
                  "/members?create=1"
                }
              >
                تعریف حساب جدید در بخش کاربران
              </Link>
            )}
          </div>
        )}
        <PageLinks
          page={data?.page || 1}
          total={data?.total || 0}
          size={20}
          label="صفحه‌بندی ارتباط اولیا"
          href={(page) => href(page)}
        />
      </ListPanel>
    </section>
  );
}
