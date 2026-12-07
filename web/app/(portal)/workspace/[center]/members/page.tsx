import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { InviteMember } from "../../../../../features/identity/InviteMember";
import Link from "next/link";
import {
  membershipDirectory,
  currentWorkspace,
} from "../../../../../features/identity/server";
import { MemberForm } from "../../../../../features/identity/MemberForm";
export default async function MembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{
    q?: string;
    page?: string;
    user?: string;
    create?: string;
  }>;
}) {
  const { center } = await params;
  const query = await searchParams;
  const [directory, workspace] = await Promise.all([
    membershipDirectory(center, query),
    currentWorkspace(center),
  ]);
  const base = "/workspace/" + encodeURIComponent(center) + "/members";
  const address = (page: number) =>
    base + "?" + new URLSearchParams({ q: query.q || "", page: String(page) });
  if (!directory) return <p>دسترسی مشاهدهٔ اعضای این مرکز را ندارید.</p>;
  const pages = Math.max(1, Math.ceil(directory.total / directory.pageSize));
  return (
    <section className="stack">
      <PageHeader
        title={
          query.create
            ? "تعریف کاربر جدید"
            : query.user
              ? "دسترسی عضو"
              : "کاربران و دسترسی‌ها"
        }
        description={
          query.create
            ? "مشخصات حساب و نقش کاربر را تعیین کنید."
            : query.user
              ? undefined
              : directory.total.toLocaleString("fa") + " عضو در مرکز"
        }
        back={
          query.user || query.create
            ? {
                href: address(Number(query.page) || 1),
                label: "کاربران و دسترسی‌ها",
              }
            : undefined
        }
      />
      {query.create ? (
        <>
          {workspace?.grants.includes("members.invite") ? (
            <InviteMember center={center} roles={directory.roles} />
          ) : (
            <p>دسترسی تعریف حساب ندارید.</p>
          )}
        </>
      ) : query.user ? (
        <>
          {directory.members.length ? (
            directory.members.map((member) => (
              <MemberForm
                key={member.username + "-" + member.revision}
                canEdit={!!workspace?.grants.includes("members.manage")}
                center={center}
                member={member}
                roles={directory.roles}
                permissions={directory.permissions}
              />
            ))
          ) : (
            <p className="card">عضو پیدا نشد.</p>
          )}
        </>
      ) : (
        <>
          <div className="members-toolbar">
            <Link
              className="button secondary-action"
              href={"/workspace/" + encodeURIComponent(center) + "/roles"}
            >
              تعریف نقش جدید
            </Link>
            <form role="search" className="members-search">
              <label htmlFor="member-search">جست‌وجوی کاربر</label>
              <div>
                <input
                  id="member-search"
                  name="q"
                  defaultValue={query.q}
                  placeholder="نام، نام کاربری یا موبایل"
                />
                <button>جست‌وجو</button>
                {query.q && <Link href={base}>پاک کردن</Link>}
              </div>
            </form>
          </div>
          {workspace?.grants.includes("members.invite") && (
            <Link className="button" href={base + "?create=1"}>
              افزودن کاربر
            </Link>
          )}
          <div className="members-table card">
            <table>
              <thead>
                <tr>
                  <th>نام و نام کاربری</th>
                  <th>نقش</th>
                  <th>وضعیت</th>
                  <th>دسترسی‌ها</th>
                </tr>
              </thead>
              <tbody>
                {directory.members.map((m) => (
                  <tr key={m.username}>
                    <td>
                      <strong>{m.name}</strong>
                      <bdi>{m.username}</bdi>
                    </td>
                    <td>
                      {directory.roles.find((r) => r.code === m.role)?.title}
                    </td>
                    <td>
                      <span
                        className={
                          m.active ? "member-state enabled" : "member-state"
                        }
                      >
                        {m.active ? "فعال" : "غیرفعال"}
                      </span>
                    </td>
                    <td>
                      <RecordActions>
                        <Link
                          href={
                            base +
                            "?" +
                            new URLSearchParams({
                              q: query.q || "",
                              page: String(directory.page),
                              user: m.username,
                            })
                          }
                        >
                          مشاهده و مدیریت
                        </Link>
                        <DeleteButton
                          center={center}
                          resource="members"
                          recordKey={m.username}
                        />
                      </RecordActions>{" "}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!directory.members.length && <p>کاربری با این مشخصات پیدا نشد.</p>}
          </div>
          <nav className="members-pagination" aria-label="صفحه‌بندی کاربران">
            {directory.page > 1 ? (
              <Link href={address(directory.page - 1)}>صفحهٔ قبل</Link>
            ) : (
              <span>صفحهٔ قبل</span>
            )}
            <span>
              صفحهٔ {directory.page.toLocaleString("fa")} از{" "}
              {pages.toLocaleString("fa")} · هر صفحه{" "}
              {directory.pageSize.toLocaleString("fa")} عضو
            </span>
            {directory.page < pages ? (
              <Link href={address(directory.page + 1)}>صفحهٔ بعد</Link>
            ) : (
              <span>صفحهٔ بعد</span>
            )}
          </nav>
        </>
      )}
    </section>
  );
}
