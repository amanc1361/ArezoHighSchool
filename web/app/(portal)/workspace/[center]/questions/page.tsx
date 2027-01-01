import { kinds } from "../../../../../features/questions/formats";
import { PageLinks } from "../../../../../components/navigation/PageLinks";
import { RecordActions } from "../../../../../features/deletion/RecordActions";
import { DeleteButton } from "../../../../../features/deletion/DeleteButton";
import { NavIcon } from "../../../../../features/workspace/NavIcon";
import Link from "next/link";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../features/identity/server";
import {
  questionData,
  type QuestionPage,
} from "../../../../../features/questions/server";
import { MobileBank } from "../../../../../features/questions/MobileBank";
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
  const root = "/workspace/" + encodeURIComponent(center) + "/questions";
  const pageLink = (page: number) =>
    root +
    "?" +
    new URLSearchParams({
      q: query.q || "",
      kind: query.kind || "",
      page: String(page),
      scope: query.scope === "shared" ? "shared" : "mine",
    });
  const shared = query.scope === "shared";
  const canCreate = w?.grants.includes("questions.design");
  const filtered = Boolean(query.q || query.kind);
  return (
    <section className="question-bank">
      <div className="question-bank-heading">
        <PageHeader title="بانک سؤال" description={data.total.toLocaleString("fa") + " سؤال" + (filtered ? " با فیلتر فعلی" : "")} />
        {canCreate && <Link className="button" href={root + "/new"}>+ تألیف سؤال</Link>}
      </div>
      <div className="question-bank-controls">
        <nav className="question-bank-scopes" aria-label="محدودهٔ بانک سؤال">
          <Link href={root + "?scope=mine"} aria-current={!shared ? "page" : undefined}><NavIcon name="exam" /> سؤال‌های من</Link>
          <Link href={root + "?scope=shared"} aria-current={shared ? "page" : undefined}><NavIcon name="users" /> عمومی دبیران</Link>
        </nav>
        <div className="question-bank-tools">
          <Link href={root + "/references"}><NavIcon name="references" /> مرجع‌های مشترک <span aria-hidden="true">←</span></Link>
          <Link prefetch={false} href={root + "/word"}><NavIcon name="word" /> ورود متن و Word <span aria-hidden="true">←</span></Link>
        </div>
      </div>
      <form className="question-bank-filter" role="search" aria-label="جست‌وجوی بانک سؤال" action={root}>
        <input type="hidden" name="scope" value={shared ? "shared" : "mine"} />
        <label className="question-bank-search">
          <input type="search" aria-label="جست‌وجوی سؤال" name="q" defaultValue={query.q} placeholder="جست‌وجو در متن سؤال یا درس…" />
        </label>
        <select aria-label="نوع سؤال در بانک" name="kind" defaultValue={query.kind || ""}>
          <option value="">همهٔ انواع سؤال</option>
          {Object.entries(kinds).map(([kind, entry]) => <option key={kind} value={kind}>{entry.label}</option>)}
        </select>
        <button type="submit">جست‌وجو</button>
        {filtered && <Link href={root + "?scope=" + (shared ? "shared" : "mine")}>پاک‌کردن فیلتر</Link>}
      </form>
      <MobileBank center={center} items={data.items} shared={shared} canCreate={!!canCreate} root={root} />
      {data.items.length ? <ul className="question-bank-list" aria-label="سؤال‌ها">
        {data.items.map((item) => {
          const href = root + "/" + item.id + (shared ? "?version=" + item.version : "");
          return <li key={item.id}>
            <div className="question-bank-item">
              <Link className="question-bank-prompt" href={href}>{item.prompt}</Link>
              <p>{kinds[item.kind || "single_choice"]?.label}
                {item.hasImage && <span> · تصویر مرجع</span>}
                {item.needsMapping && <span> · درس تعیین نشده</span>}
              </p>
            </div>
            <div className="question-bank-meta">
              <strong>{item.subject || "بدون درس"}</strong>
              <small>{item.author} · {item.isPublic ? "عمومی" : "خصوصی"} · نسخهٔ {item.version.toLocaleString("fa")}</small>
            </div>
            <RecordActions>
              <Link href={href} aria-label={"باز کردن سؤال " + item.prompt.slice(0, 60)}><span aria-hidden="true">←</span> مشاهده</Link>
              {item.canEdit && <DeleteButton center={center} resource="questions" recordKey={item.id} recordTitle={item.prompt.slice(0, 100)} />}
            </RecordActions>
          </li>;
        })}
      </ul> : <div className="question-bank-empty">
        <span className="question-bank-empty-icon"><NavIcon name="exam" /></span>
        <h2>{filtered ? "سؤالی مطابق فیلتر پیدا نشد" : shared ? "هنوز سؤال عمومی وجود ندارد" : "بانک سؤال شما خالی است"}</h2>
        {filtered ? <Link className="question-bank-empty-action" href={root + "?scope=" + (shared ? "shared" : "mine")}>پاک‌کردن فیلترها</Link> :
          !shared && canCreate ? <Link className="question-bank-empty-action" href={root + "/new"}>تألیف نخستین سؤال</Link> : null}
      </div>}
      <PageLinks page={data.page} total={data.total} size={data.pageSize} label="صفحه‌بندی سؤال‌ها" href={pageLink} />
    </section>
  );
}
