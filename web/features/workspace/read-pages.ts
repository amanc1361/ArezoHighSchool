import { read, type Page } from "../classroom/types";

// Follow the server's page size; summaries must not silently stop at page one.
export async function readPages<T>(endpoint: string, signal: AbortSignal): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const url = new URL(endpoint, window.location.origin);
    url.searchParams.set("page", String(page));
    const result = await read<Page<T>>(url.pathname + url.search, signal);
    items.push(...result.items);
    if (items.length >= result.total) return items;
    if (!result.items.length || result.pageSize < 1)
      throw Error("دریافت فهرست کامل نشد. دوباره تلاش کنید.");
  }
}
