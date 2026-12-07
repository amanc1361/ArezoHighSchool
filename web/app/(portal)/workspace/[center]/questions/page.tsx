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
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { center } = await params,
    query = await searchParams;
  const [w, data] = await Promise.all([
    currentWorkspace(center),
    questionData<QuestionPage>(center, "?" + new URLSearchParams(query)),
  ]);
  if (!data) return <p>اختیار مشاهدهٔ بانک سؤال این مرکز را ندارید.</p>;
  const root = "/workspace/" + encodeURIComponent(center) + "/questions",
    pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const pageLink = (page: number) =>
    root + "?" + new URLSearchParams({ q: query.q || "", page: String(page) });
  return (
    <section className="stack">
      <PageHeader
        title="بانک سؤال"
        description={data.total.toLocaleString("fa") + " سؤال در مرکز"}
      />
      <ListPanel>
        <ListToolbar
          actions={
            <>
              {w?.grants.includes("questions.design") && (
                <Link className="button" href={root + "/new"}>
                  + تألیف سؤال
                </Link>
              )}
            </>
          }
        >
          <form role="search">
            <label htmlFor="question-search">جست‌وجوی سؤال</label>
            <div>
              <input
                id="question-search"
                name="q"
                defaultValue={query.q}
                placeholder="صورت سؤال یا درس"
              />
              <button>جست‌وجو</button>
              {query.q && <Link href={root}>پاک کردن</Link>}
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
                    {item.hasImage && <small>دارای تصویر مرجع</small>}
                    {item.needsMapping && (
                      <small>نیازمند انتخاب درس و مبحث از تعاریف آموزشی</small>
                    )}
                  </td>
                  <td>
                    {item.subject}
                    <small>{item.author}</small>
                  </td>
                  <td>
                    <span className="question-version">
                      نسخهٔ {item.version.toLocaleString("fa")}
                    </span>
                  </td>
                  <td>
                    <RecordActions>
                      <Link href={root + "/" + item.id}>باز کردن سؤال</Link>
                      <DeleteButton
                        center={center}
                        resource="questions"
                        recordKey={item.id}
                      />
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
                  : "یک سؤال تصویری بسازید و پیش‌نمایش آن را در موبایل ببینید."}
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
