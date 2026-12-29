import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { SiteEditor } from "../../../../../features/identity/SiteEditor";
import { currentWorkspace } from "../../../../../features/identity/server";
import { siteDocument } from "../../../../../features/public-site/server";
import "../../../../../features/identity/site-editor.css";
export default async function SitePage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const w = await currentWorkspace(center);
  if (! ["school","academy"].includes(center) || !w?.grants.includes("site.edit"))
    return <p>اختیار ویرایش سایت این مجموعه را ندارید.</p>;
  const doc = await siteDocument(true,center);
  return (
    <section className="stack">
      <PageHeader
        title="مدیریت محتوای سایت"
        description="ویرایش، پیش‌نمایش و انتشار صفحات عمومی"
        back={{ href: "/workspace/" + center, label: "پیشخوان" }}
      />
      <SiteEditor
        initial={doc}
        center={center}
        canPublish={w.grants.includes("site.publish")}
      />
    </section>
  );
}
