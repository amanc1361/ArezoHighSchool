import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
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
import { Suspense } from "react";
import { SkeletonRows } from "../../../../../features/workspace/Skeleton";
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
    invite?: string;
  }>;
}) {
  const { center } = await params;
  const query = await searchParams;
  // Header streams first; the directory (one API call, deduped by cache()
  // between the count and the list) fills in under a section skeleton.
  const workspace = await currentWorkspace(center);
  const base = "/workspace/" + encodeURIComponent(center) + "/members";
  const address = (page: number) =>
    base + "?" + new URLSearchParams({ q: query.q || "", page: String(page) });
  return (
    <section className={query.user && !query.create ? "stack member-page" : "stack"}>
      <PageHeader
        title={
          query.create
            ? query.invite ? "فعال‌سازی دعوت بدون پیامک" : "تعریف کاربر جدید"
            : query.user
              ? "دسترسی عضو"
              : "کاربران و دسترسی‌ها"
        }
        description={
          query.create
            ? "مشخصات و رمز حساب را تعیین کنید؛ حساب بلافاصله فعال می‌شود."
            : query.user
              ? undefined
              : (
                <Suspense fallback={<span className="perf-skeleton-bar perf-skeleton-sub" aria-hidden="true" />}>
                  <MemberCount center={center} query={query} />
                </Suspense>
              )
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
      <Suspense fallback={<SkeletonRows count={6} label="در حال دریافت فهرست اعضا" />}>
        <MembersSection center={center} query={query} workspace={workspace} />
      </Suspense>
    </section>
  );
}

async function MemberCount({ center, query }: { center: string; query: { q?: string; page?: string; user?: string } }) {
  const directory = await membershipDirectory(center, query);
  return <>{directory ? directory.total.toLocaleString("fa") + " عضو در مرکز" : ""}</>;
}

async function MembersSection({ center, query, workspace }: {
  center: string;
  query: { q?: string; page?: string; user?: string; create?: string; invite?: string };
  workspace: Awaited<ReturnType<typeof currentWorkspace>>;
}) {
  const directory = await membershipDirectory(center, query);
  const base = "/workspace/" + encodeURIComponent(center) + "/members";
  const address = (page: number) =>
    base + "?" + new URLSearchParams({ q: query.q || "", page: String(page) });
  if (!directory) return <p>دسترسی مشاهدهٔ اعضای این مرکز را ندارید.</p>;
  return (
    <>
      {query.create ? (
        <>
          {workspace?.grants.includes("members.invite") ? (
            <InviteMember
              key={query.invite || "new"}
              center={center}
              roles={directory.roles}
              initial={(directory.pending || []).find((item) => item.username === query.invite)}
            />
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
          <ListPanel>
            <ListToolbar
              actions={
                <>
                  {workspace?.grants.includes("roles.manage") && (
                    <Link
                      className="button secondary-action"
                      href={"/workspace/" + encodeURIComponent(center) + "/roles"}
                    >
                      تعریف نقش جدید
                    </Link>
                  )}
                  {workspace?.grants.includes("members.invite") && (
                    <Link className="button" href={base + "?create=1"}>
                      افزودن کاربر
                    </Link>
                  )}
                </>
              }
            >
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
            </ListToolbar>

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
                      <td data-label="نام و نام کاربری">
                        <strong>{m.name}</strong>
                        <bdi>{m.username}</bdi>
                      </td>
                      <td data-label="نقش">
                        {directory.roles.find((r) => r.code === m.role)?.title}
                      </td>
                      <td data-label="وضعیت">
                        <span
                          className={
                            m.active ? "member-state enabled" : "member-state"
                          }
                        >
                          {m.active ? "فعال" : "غیرفعال"}
                        </span>
                      </td>
                      <td data-label="دسترسی‌ها">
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
              {!directory.members.length && (
                <p>کاربری با این مشخصات پیدا نشد.</p>
              )}
            </div>
            <PageLinks
              page={directory?.page || 1}
              total={directory?.total || 0}
              size={directory?.pageSize || 20}
              label="صفحه‌بندی کاربران"
              href={(page) => address(page)}
            />
          </ListPanel>
          {!!directory.pending?.length && workspace?.grants.includes("members.invite") && <section className="card pending-invitations">
            <h2>دعوت‌های منتظر تأیید موبایل</h2>
            <p>می‌توانید برای هر دعوت رمز تعیین کنید و حساب را مستقیم فعال کنید.</p>
            <ul>{directory.pending.map((item) => <li key={item.username}>
              <span><strong>{item.name}</strong> <bdi>@{item.username}</bdi></span>
              <Link className="button" href={base + "?create=1&invite=" + encodeURIComponent(item.username)}>تعیین رمز و فعال‌سازی</Link>
            </li>)}</ul>
          </section>}
        </>
      )}
    </>
  );
}
