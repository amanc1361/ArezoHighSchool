import { cookies } from "next/headers";
import "../../features/public-site/site.css";
import "../../features/public-site/redesign.css";
import { PublicFrame } from "../../features/public-site/PublicFrame";
import "../../features/public-site/brands.css";
import { siteDocument } from "../../features/public-site/server";
import { ContentProvider } from "../../features/public-site/ContentProvider";
export async function generateMetadata() {
  const { content } = await siteDocument();
  return {
    title: content.texts.copy39.value,
    description: content.texts.copy61.value,
    icons: { icon: content.branding.logo },
    openGraph: { title: content.texts.copy39.value, description: content.texts.copy61.value, locale: "fa_IR", type: "website" },
    other: { "page-type": "service", "site-kind": "other" },
  };
}
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { content } = await siteDocument();
  return (
    <html dir="rtl" lang="fa" data-type="service">
      <body>
        {(await cookies()).get("arezo_preview")?.value==="1" && (
          <div className="preview-notice">
            پیش‌نمایش پیش‌نویس{" "}
            <a href="/site-preview?exit=1">پایان پیش‌نمایش</a>
          </div>
        )}
        <ContentProvider content={content}>
          <PublicFrame>{children}</PublicFrame>
        </ContentProvider>
      </body>
    </html>
  );
}
