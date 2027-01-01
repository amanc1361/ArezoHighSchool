import { PageLinks } from "../../../../../components/navigation/PageLinks";
import type { components } from "../../../../../features/identity/schema";
import Link from "next/link";
import { cookies } from "next/headers";
import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import { MobileHelp } from "../../../../../features/workspace/MobileHelp";
type Data = components["schemas"]["DeletionPage"];
export default async function Records({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{
    resource?: string;
    mode?: string;
    q?: string;
    page?: string;
  }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (!w?.grants.some((g) => g.endsWith(".delete")))
    return <p>اختیار حذف و بازیابی اطلاعات این مرکز را ندارید.</p>;
  const root = `/workspace/${encodeURIComponent(center)}/deletions`,
    deleted = q.mode === "deleted";
  const query = new URLSearchParams({
    resource: q.resource || "",
    mode: deleted ? "deleted" : "live",
    q: q.q || "",
    page: q.page || "1",
  });
  const token = (await cookies()).get("arezo_session");
  const res = await fetch(
    new URL(
      `/api/centers/${encodeURIComponent(center)}/deletions?${query}`,
      process.env.API_ORIGIN,
    ),
    {
      cache: "no-store",
      headers: {
        Cookie: "arezo_session=" + encodeURIComponent(token?.value || ""),
      },
    },
  );
  if (res.status === 403) return <p>اختیار این بخش را ندارید.</p>;
  if (res.status === 404)
    return (
      <div className="records-intro">
        <p>بخش انتخاب‌شده پیدا نشد.</p>
        <Link href={root}>بازگشت به مدیریت رکوردها</Link>
      </div>
    );
  if (!res.ok) throw Error("Records API unavailable");
  const data: Data = await res.json(),
    resource = data.resources.some((r) => r.code === q.resource)
      ? q.resource!
      : data.resources[0].code;
  const href = (mode: string, page = 1) =>
      root +
      "?" +
      new URLSearchParams({ resource, mode, q: q.q || "", page: String(page) }),
    pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <section className="records-page">
      <PageHeader
        title="حذف و بازیابی اطلاعات"
        description="مدیریت رکوردهای مرکز، بررسی وابستگی‌ها و بازیابی موارد حذف‌شده"
      />
      <div className="records-intro">
        <MobileHelp short="حذف، رکورد را از فهرست‌ها خارج می‌کند؛ سوابق می‌مانند و از همین بخش قابل بازیابی‌اند. موارد دارای وابستگی را اول از محل استفاده جدا کنید.">
          حذف، رکورد را از فهرست‌ها و انتخاب‌های جدید خارج می‌کند. سوابق نگهداری
          می‌شوند و موارد حذف‌شده از همین بخش قابل بازیابی‌اند. موارد دارای
          وابستگی ابتدا باید از محل استفاده جدا شوند. شناسه‌ها و کدهای رکورد
          حذف‌شده برای بازیابی محفوظ می‌مانند.
        </MobileHelp>
      </div>
      <nav className="records-tabs" aria-label="وضعیت رکوردها">
        <Link href={href("live")} aria-current={!deleted ? "page" : undefined}>
          رکوردهای موجود
        </Link>
        <Link
          href={href("deleted")}
          aria-current={deleted ? "page" : undefined}
        >
          موارد حذف‌شده
        </Link>
      </nav>
      <form className="records-filters" role="search">
        <input type="hidden" name="mode" value={deleted ? "deleted" : "live"} />
        <label>
          بخش سامانه
          <select name="resource" defaultValue={resource}>
            {data.resources.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          جست‌وجوی رکورد
          <input
            name="q"
            defaultValue={q.q || ""}
            maxLength={200}
            placeholder="عنوان یا شناسهٔ رکورد"
          />
        </label>
        <button className="button">جست‌وجو</button>
      </form>
      <div className="records-table-wrap">
        <table className="records-table">
          <thead>
            <tr>
              <th>رکورد</th>
              <th>{deleted ? "تاریخ حذف" : "وضعیت"}</th>
              <th>عملیات</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((v) => (
              <tr key={v.resource + v.key}>
                <td data-label="رکورد">
                  {!deleted &&
                    (v.resource === "site-media" ||
                      (v.resource === "question-images" &&
                        w.grants.some(
                          (g) =>
                            g === "questions.view" || g === "questions.design",
                        ))) && (
                      <img
                        className="records-thumbnail"
                        alt="پیش‌نمایش رسانه"
                        src={
                          v.resource === "site-media"
                            ? "/api/site/media/" + v.key
                            : "/api/centers/" +
                              encodeURIComponent(center) +
                              "/questions/images/" +
                              v.key
                        }
                      />
                    )}
                  <strong>{v.title}</strong>
                  <small>{v.key}</small>
                </td>
                <td data-label={deleted ? "تاریخ حذف" : "وضعیت"}>
                  {deleted ? (
                    <time dateTime={v.deletedAt}>
                      {new Date(v.deletedAt).toLocaleString("fa-IR", {
                        timeZone: "Asia/Tehran",
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </time>
                  ) : (
                    <span className="records-status">موجود</span>
                  )}
                </td>
                <td data-label="عملیات">
                  <DeleteButton
                    center={center}
                    resource={v.resource}
                    recordKey={v.key}
                    restore={deleted}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.items.length === 0 && (
          <div className="records-empty">
            <strong>
              {deleted ? "رکورد حذف‌شده‌ای پیدا نشد" : "رکوردی پیدا نشد"}
            </strong>
            <p>بخش انتخاب‌شده و عبارت جست‌وجو را بررسی کنید.</p>
          </div>
        )}
      </div>
      <PageLinks
        page={data?.page || 1}
        total={data?.total || 0}
        size={data?.pageSize || 20}
        label="صفحه‌بندی"
        href={(page) => href(deleted ? "deleted" : "live", page)}
      />
    </section>
  );
}
