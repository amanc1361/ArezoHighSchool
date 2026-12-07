import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import type { APIRequestContext, Page } from "playwright-core";
export async function educationReferences(
  request: APIRequestContext,
  center = "school",
) {
  const root = "/api/centers/" + center + "/education/catalog";
  async function create(
    kind: string,
    title: string,
    parentId = "",
    trackId = "",
  ) {
    const r = await request.post(root, {
      data: {
        requestId: randomUUID(),
        expectedRevision: 0,
        value: {
          id: "",
          revision: 0,
          kind,
          title,
          code: randomUUID(),
          parentId,
          trackId,
          active: true,
        },
      },
    });
    assert.equal(r.status(), 200, await r.text());
    return r.json();
  }
  const track = await create("track", "رشته " + randomUUID().slice(0, 8));
  const course = await create(
    "course",
    "مبانی هنر " + randomUUID().slice(0, 8),
    "",
    track.id,
  );
  const topic = await create(
    "topic",
    "رنگ " + randomUUID().slice(0, 8),
    course.id,
  );
  return { course, topic };
}
export async function chooseCatalog(page: Page, label: string, title: string) {
  await page
    .getByRole("button", { name: new RegExp("^" + label + " ") })
    .click();
  await page
    .getByRole("textbox", { name: "جست‌وجوی " + label, exact: true })
    .fill(title);
  await page.getByRole("button", { name: new RegExp("^" + title) }).click();
}
