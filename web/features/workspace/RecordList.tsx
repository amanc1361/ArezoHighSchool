"use client";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { normalizeDigits } from "../../lib/locale";
import { normalizeSearch } from "./search";
import { DialogPortal } from "../../components/overlays/DialogPortal";
import "../../components/overlays/dialogs.css";
import { NavIcon } from "./NavIcon";
import "./record-list.css";

export type RecordListItem = {
  id: string;
  searchText: string;
  filter?: string;
  content: ReactNode;
};
export type RecordLayout = "full" | "details" | "simple" | "readonly" | "metadata";

export function RecordList({
  title, items, total = items.length, page = 1, pageSize = items.length,
  columns = ["عنوان و مشخصات", "جزئیات", "وضعیت", "عملیات"], layout = "full",
  search = false, filters = [], toolbar, footer, headingRef,
  emptyTitle = "موردی برای نمایش وجود ندارد", emptyDescription,
}: {
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  items: RecordListItem[];
  total?: number;
  page?: number;
  pageSize?: number;
  columns?: [string, string, string, string];
  layout?: RecordLayout;
  search?: boolean;
  filters?: { value: string; label: string }[];
  toolbar?: ReactNode;
  footer?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const id = useId();
  const sheet = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const filterSelect = useRef<HTMLSelectElement>(null);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const params = useSearchParams();
  const routeQuery = search ? (params.get("listSearch") || "").slice(0, 100) : "";
  const requestedFilter = params.get("listStatus") || "";
  const filter = filters.some((item) => item.value === requestedFilter) ? requestedFilter : "";
  const [query, setQuery] = useState(routeQuery);
  useEffect(() => setQuery(routeQuery), [routeQuery, pathname, page, title]);

  function sameRoute(url: URL) {
    const current = new URLSearchParams(url.search);
    const rendered = new URLSearchParams(params.toString());
    for (const key of ["listSearch", "listStatus"]) { current.delete(key); rendered.delete(key); }
    current.sort(); rendered.sort();
    return url.pathname === pathname && current.toString() === rendered.toString();
  }
  function remember(key: string, value: string) {
    const url = new URL(window.location.href);
    if (!sameRoute(url)) return;
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }
  const normalized = search ? normalizeSearch(normalizeDigits(query.trim())).toLowerCase() : "";
  const visible = items.filter((item) =>
    (!filter || item.filter === filter) &&
    (!normalized || normalizeSearch(normalizeDigits(item.searchText)).toLowerCase().includes(normalized)),
  );
  const localFilter = items.length > 0 && (!!normalized || !!filter);
  const showSearch = search && items.length > 0;
  const showFilters = filters.length > 0 && items.length > 0;
  const filterLabel = filters.find((option) => option.value === filter)?.label ?? "همهٔ موارد";

  function clearSearch() {
    setQuery("");
    remember("listSearch", "");
    searchInput.current?.focus();
  }
  const displayedColumns = columns.filter((_, index) =>
    layout === "simple" ? index === 0 || index === 3 : layout === "metadata" ? index === 0 || index === 1 : layout === "details" ? index !== 2 : layout === "readonly" ? index !== 3 : true,
  );
  const pageStart = (Math.max(1, page) - 1) * Math.max(1, pageSize) + 1;
  const resultSummary = localFilter
    ? `${visible.length.toLocaleString("fa")} از ${items.length.toLocaleString("fa")} مورد این صفحه`
    : items.length ? `نمایش ${pageStart.toLocaleString("fa")} تا ${(pageStart + items.length - 1).toLocaleString("fa")}` : "";

  return (
    <section className="record-list" data-layout={layout} aria-labelledby={id + "-title"}>
      <header className="record-list-context">
        <div>
          <h2 id={id + "-title"} ref={headingRef} tabIndex={-1}>{title}</h2>
          <span className="record-list-total">{total.toLocaleString("fa")} مورد</span>
        </div>
        <p id={id + "-results"} role="status" aria-atomic="true">{resultSummary}</p>
      </header>
      {(toolbar || showSearch || showFilters) && (
        <div className="record-list-tools">
          {toolbar}
          {(showSearch || showFilters) && (
            <div className="record-list-local-tools">
              {showSearch && (
                <div className="record-list-search">
                  <div className="record-list-input">
                    <NavIcon name="search" />
                    <input
                      ref={searchInput}
                      id={id + "-search"} type="search" maxLength={100} data-record-search
                      aria-label="جست‌وجو در این صفحه"
                      value={query} onChange={(e) => setQuery(e.target.value)}
                      onBlur={() => remember("listSearch", query.trim())}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && query) { e.preventDefault(); clearSearch(); }
                        if (e.key === "Enter") { e.preventDefault(); remember("listSearch", query.trim()); }
                      }}
                      aria-describedby={id + "-results"} placeholder="جست‌وجو در این صفحه…"
                    />
                    {query && <button type="button" className="record-search-clear" aria-label="پاک‌کردن جست‌وجو"
                      onClick={clearSearch}><span aria-hidden="true">×</span></button>}
                  </div>
                </div>
              )}
              {showFilters && (
                <div className="record-list-filter-group">
                  <label className="record-list-filter">
                    <span>فیلتر در این صفحه</span>
                    <select ref={filterSelect} value={filter} onChange={(e) => remember("listStatus", e.target.value)}
                      aria-label="فیلتر در این صفحه" aria-describedby={id + "-results"}>
                      <option value="">همهٔ موارد</option>
                      {filters.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </label>
                  <button ref={filterTrigger} type="button" className="record-filter-open" aria-haspopup="dialog"
                    aria-label={`فیلتر در این صفحه، ${filterLabel}`}
                    onClick={() => sheet.current?.showModal()}>
                    {filterLabel}
                    <NavIcon name="chevron" />
                  </button>
                  {filter && (
                    <button type="button" className="record-list-clear" aria-label="پاک‌کردن فیلتر" title="پاک‌کردن فیلتر"
                      onClick={() => {
                        remember("listStatus", "");
                        filterSelect.current?.focus();
                        if (document.activeElement !== filterSelect.current) filterTrigger.current?.focus();
                      }}>
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                  <DialogPortal>
                    <dialog className="record-dialog record-filter-sheet" ref={sheet} aria-labelledby={id + "-filter-title"}>
                      <header>
                        <h2 id={id + "-filter-title"}>فیلتر در این صفحه</h2>
                        <button type="button" onClick={() => sheet.current?.close()}>بستن</button>
                      </header>
                      <div className="record-dialog-body">
                        {[{ value: "", label: "همهٔ موارد" }, ...filters].map((option) => (
                          <button key={option.value} type="button" aria-pressed={option.value === filter}
                            onClick={() => {
                              remember("listStatus", option.value);
                              sheet.current?.close();
                            }}>
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </dialog>
                  </DialogPortal>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {visible.length > 0 ? (
        <>
          <div className="record-list-columns" aria-hidden="true">{displayedColumns.map((column, i) => <span key={i}>{column}</span>)}</div>
          <div className="record-list-items" role="list" aria-label={title}>
            {visible.map((item) => <div role="listitem" className="record-list-item" key={item.id}>{item.content}</div>)}
          </div>
        </>
      ) : (
        <div className="record-list-empty">
          <span className="record-list-empty-icon" aria-hidden="true"><NavIcon name={localFilter ? "search" : "references"} /></span>
          <div>
            <h3>{localFilter ? "نتیجه‌ای در این صفحه پیدا نشد" : total > 0 ? "این صفحه دیگر موردی ندارد" : emptyTitle}</h3>
            <p>{localFilter ? (normalized && filter ? "جست‌وجو یا فیلتر را تغییر دهید." : filter ? "وضعیت دیگری انتخاب کنید." : "عبارت دیگری جست‌وجو کنید.") : total > 0 ? "از صفحه‌بندی پایین به صفحهٔ قبل برگردید." : emptyDescription || "موارد در دسترس شما در این بخش نمایش داده می‌شوند."}</p>
          </div>
        </div>
      )}
      {footer && <footer className="record-list-footer">{footer}</footer>}
    </section>
  );
}
