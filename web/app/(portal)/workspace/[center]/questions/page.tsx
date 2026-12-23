import { kinds } from "../../../../../features/questions/formats";
import { ListToolbar } from "../../../../../features/workspace/ListToolbar";
import { ListPanel } from "../../../../../features/workspace/ListPanel";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import Link from "next/link";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../features/identity/server";
import {
  questionData,
  type QuestionPage,
} from "../../../../../features/questions/server";
import "./questions.css";
export default async function Questions({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ q?: string; page?: string; kind?: string; scope?: string }>;
}) {
  const { center } = await params,
    query = await searchParams;
  if (query.kind && !Object.hasOwn(kinds, query.kind))
    return (
      <p>
        نوع سؤال انتخاب‌شده معتبر نیست.{" "}
        <Link href={"/workspace/" + encodeURIComponent(center) + "/questions"}>
          بازگشت به بانک سؤال
        </Link>
      </p>
    );
  const [w, data] = await Promise.all([
    currentWorkspace(center),
    questionData<QuestionPage>(center, "?" + new URLSearchParams({ ...query, scope: query.scope === "shared" ? "shared" : "mine" })),
  ]);
  if (!data) return <p>اختیار مشاهدهٔ بانک سؤال این مرکز را ندارید.</p>;
  const root = "/workspace/" + encodeURIComponent(center) + "/questions",
    pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const pageLink = (page: number) =>
    root +
    "?" +
    new URLSearchParams({
      q: query.q || "",
      kind: query.kind || "",
      page: String(page),
      scope: query.scope === "shared" ? "shared" : "mine",
    });
  return (
    <section className="stack">
      <PageHeader
        title="بانک سؤال"
        description="بانک شخصی شما خصوصی است؛ سؤال عمومی را فقط صاحب آن برای دبیران مرکز به اشتراک می‌گذارد."
      />
      <nav className="question-history" aria-label="محدودهٔ بانک سؤال">
        <Link href={root + "?scope=mine"} aria-current={query.scope !== "shared" ? "page" : undefined}>بانک سؤال من</Link>
        <Link href={root + "?scope=shared"} aria-current={query.scope === "shared" ? "page" : undefined}>سؤال‌های عمومی دبیران</Link>
      </nav>
      <ListPanel>
        <ListToolbar
          actions={
            <>
              <Link href={root + "/word"}>ورود و خروج Word</Link>
              <Link href={root + "/references"}>مرجع‌های مشترک</Link>
              {w?.grants.includes("questions.design") && (
                <Link className="button" href={root + "/new"}>
                  + تألیف سؤال
                </Link>
              )}
            </>
          }
        >
          <form role="search" action={root} method="get">
            <input type="hidden" name="scope" value={query.scope === "shared" ? "shared" : "mine"} />
            <label htmlFor="question-search">جست‌وجوی سؤال</label>
            <div>
              <input
                id="question-search"
                name="q"
                defaultValue={query.q}
                placeholder="صورت سؤال یا درس"
              />
              <label>
                نوع سؤال در بانک
                <select
                  aria-label="نوع سؤال در بانک"
                  name="kind"
                  defaultValue={query.kind || ""}
                >
                  <option value="">همهٔ انواع</option>
                  {Object.entries(kinds).map(([kind, entry]) => (
                    <option key={kind} value={kind}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </label>
              <button>جست‌وجو</button>
              {(query.q || query.kind) && <Link href={root + "?scope=" + (query.scope === "shared" ? "shared" : "mine")}>پاک کردن</Link>}
            </div>
          </form>
        </ListToolbar>
        <div className="question-list">
          <table>
            <thead>
              <tr>
                <th>صورت سؤال</th>
                <th>درس و مؤلف</th>
                <th>نسخه</th>
                <th>مشاهده</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>
                      {item.prompt.length > 130
                        ? item.prompt.slice(0, 130) + "…"
                        : item.prompt}
                    </strong>
                    <small>{kinds[item.kind || "single_choice"].label}</small>
                    {item.hasImage && <small>دارای تصویر مرجع</small>}
                    {item.needsMapping && (
                      <small>نیازمند انتخاب درس از تعاریف آموزشی</small>
                    )}
                  </td>
                  <td>
                    {item.subject}
                    <small>{item.author}</small>
                    <small>{item.isPublic ? "عمومی میان دبیران" : "خصوصی"}</small>
                  </td>
                  <td>
                    <span className="question-version">
                      نسخهٔ {item.version.toLocaleString("fa")}
                    </span>
                  </td>
                  <td>
                    <RecordActions>
                      <Link href={root + "/" + item.id + (query.scope==="shared"?"?version="+item.version:"")}>باز کردن سؤال</Link>
                      {item.canEdit && <DeleteButton center={center} resource="questions" recordKey={item.id} recordTitle={item.prompt.slice(0,100)} />}
                    </RecordActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && (
            <div className="question-empty">
              <h2>
                {query.q ? "سؤالی پیدا نشد" : "بانک سؤال آمادهٔ اولین اثر شماست"}
              </h2>
              <p>
                {query.q
                  ? "عبارت دیگری جست‌وجو کنید."
                  : "یک سؤال بسازید و پیش‌نمایش آن را در موبایل ببینید."}
              </p>
            </div>
          )}
        </div>
        <PageLinks
          page={data?.page || 1}
          total={data?.total || 0}
          size={data?.pageSize || 20}
          label="صفحه‌بندی سؤال‌ها"
          href={(page) => pageLink(page)}
        />
      </ListPanel>
    </section>
  );
}
