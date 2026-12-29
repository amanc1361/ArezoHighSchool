import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { SectionHeader } from "../../../../../features/workspace/SectionHeader";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import Link from "next/link";
import { PlanningCell } from "../../../../../features/planning/PlanningCell";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../features/identity/server";
import { educationData } from "../../../../../features/education/server";
import { DefinitionAction } from "../../../../../features/planning/RecordActions";
import type {
  Page,
  Space,
  Definition,
} from "../../../../../features/planning/types";
import "./planning.css";
const tabs = {
  spaces: "فضاهای آموزشی",
  equipment: "تجهیزات",
  "space-type": "نوع‌های فضا",
};
export default async function Resources({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ tab?: string; q?: string; page?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (
    !w ||
    w.role === "student" || w.role === "guardian" || !w.grants.some((g) => g === "education.view" || g === "education.manage")
  )
    return <p>اختیار مشاهدهٔ منابع آموزشی را ندارید.</p>;
  const tab = (q.tab && q.tab in tabs ? q.tab : "spaces") as keyof typeof tabs,
    root = "/workspace/" + encodeURIComponent(center) + "/resources",
    manage = w.grants.includes("education.manage"),
    args = new URLSearchParams({ q: q.q || "", page: q.page || "1" });
  const spaces =
      tab === "spaces"
        ? await educationData<Page<Space>>(center, "/spaces?" + args)
        : null,
    defs =
      tab !== "spaces"
        ? await educationData<Page<Definition>>(
            center,
            "/resource-definitions?" + args + "&kind=" + tab,
          )
        : null,
    data = spaces || defs,
    pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || 20))),
    href = (page: number) =>
      root +
      "?" +
      new URLSearchParams({ tab, q: q.q || "", page: String(page) });
  return (
    <section className="planning-page">
      <PageHeader
        title="فضا و تجهیزات"
        description="ظرفیت و امکانات واقعی محیط‌های آموزشی مرکز"
      />
      <div className="resource-navigation">
        <nav className="planning-tabs" aria-label="بخش‌های منابع آموزشی">
          {Object.entries(tabs).map(([key, title]) => (
            <Link
              key={key}
              href={root + "?tab=" + key}
              aria-current={tab === key ? "page" : undefined}
            >
              {title}
            </Link>
          ))}
        </nav>
        <SectionHeader
          title={<span className="visually-hidden">{tabs[tab]}</span>}
          description={
            <>
              {tab === "spaces"
                ? "برای هر کلاس، کارگاه یا سالن، نوع فضا، ظرفیت و تجهیزات موجود را ثبت کنید."
                : tab === "equipment"
                  ? "تجهیزات را یک‌بار تعریف کنید و تعداد موجود در هر فضا را جدا تعیین کنید."
                  : "نوع‌های فضا مبنای مقایسهٔ نیاز درس با محل برگزاری هستند."}
            </>
          }
          count={data?.total}
        />
      </div>
      <ListPanel>
        <ListToolbar
          actions={
            <>
              {manage &&
                (tab === "spaces" ? (
                  <Link className="button" href={root + "/new"}>
                    + تعریف فضا
                  </Link>
                ) : (
                  <DefinitionAction center={center} kind={tab} />
                ))}
            </>
          }
        >
          <form role="search">
            <input type="hidden" name="tab" value={tab} />
            <label htmlFor="resource-search">جست‌وجوی {tabs[tab]}</label>
            <div>
              <input
                id="resource-search"
                name="q"
                defaultValue={q.q}
                placeholder="نام یا کد موردنظر"
              />
              <button>جست‌وجو</button>
            </div>
          </form>
        </ListToolbar>
        {data?.items.length ? (
          <div className="planning-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">نام و کد</th>
                  {spaces ? (
                    <>
                      <th scope="col">نوع و محل</th>
                      <th scope="col">ظرفیت</th>
                      <th scope="col">تجهیزات</th>
                    </>
                  ) : null}
                  <th scope="col">وضعیت</th>
                  <th scope="col">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {spaces
                  ? spaces.items.map((v) => (
                      <tr key={v.id}>
                        <PlanningCell label="فضا">
                          <strong>{v.title}</strong>
                          <small>{v.code}</small>
                        </PlanningCell>
                        <PlanningCell label="نوع و محل">
                          {v.kindTitle}
                          <small>{v.location || "محل ثبت نشده"}</small>
                        </PlanningCell>
                        <PlanningCell label="ظرفیت">
                          {v.capacity.toLocaleString("fa")} نفر
                        </PlanningCell>
                        <PlanningCell label="تجهیزات">
                          {v.equipment.length.toLocaleString("fa")} نوع
                          <small>
                            {v.equipment
                              .map(
                                (i) =>
                                  i.title +
                                  " × " +
                                  i.quantity.toLocaleString("fa"),
                              )
                              .join("، ") || "تجهیزی ثبت نشده"}
                          </small>
                        </PlanningCell>
                        <PlanningCell label="وضعیت">
                          <span className="planning-status">
                            {v.active ? "فعال" : "غیرفعال"}
                          </span>
                        </PlanningCell>
                        <PlanningCell label="عملیات">
                          <RecordActions>
                            <Link href={root + "/" + v.id}>
                              {manage ? "مشاهده و ویرایش" : "مشاهده"} ←
                            </Link>
                            <DeleteButton
                              center={center}
                              resource="spaces"
                              recordKey={v.id}
                            />
                          </RecordActions>
                        </PlanningCell>
                      </tr>
                    ))
                  : defs?.items.map((v) => (
                      <tr key={v.id}>
                        <PlanningCell label="تعریف">
                          <strong>{v.title}</strong>
                          <small>{v.code}</small>
                        </PlanningCell>
                        <PlanningCell label="وضعیت">
                          <span className="planning-status">
                            {v.active ? "فعال" : "غیرفعال"}
                          </span>
                        </PlanningCell>
                        <PlanningCell label="عملیات">
                          {manage ? (
                            <DefinitionAction
                              center={center}
                              kind={v.kind}
                              initial={v}
                            />
                          ) : (
                            "فقط مشاهده"
                          )}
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
              {q.q ? "نتیجه‌ای پیدا نشد" : "هنوز تعریفی در این بخش وجود ندارد"}
            </h3>
            <p>
              {tab === "spaces"
                ? "ابتدا نوع فضا و تجهیزات را تعریف کنید، سپس اولین فضای آموزشی را اضافه کنید."
                : "از دکمهٔ تعریف جدید برای شروع استفاده کنید."}
            </p>
          </div>
        )}
        {data && (
          <PageLinks
            page={data?.page || 1}
            total={data?.total || 0}
            size={20}
            label="صفحه‌بندی منابع"
            href={(page) => href(page)}
          />
        )}
      </ListPanel>
    </section>
  );
}
