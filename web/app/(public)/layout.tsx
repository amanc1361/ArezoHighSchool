import { cookies } from "next/headers";
import Image from "next/image";
import "../../features/public-site/site.css";
import "../../features/public-site/redesign.css";
import { Header } from "../../features/public-site/Header";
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
          <Header />
          <main id="main">{children}</main>
          <footer className="footer">
            <div className="inner between">
              <a href="/" className="brand">
                <Image src={content.branding.logo} alt="" width={52} height={52} sizes="52px" unoptimized={!content.branding.logo.startsWith("/assets/")} />
                <span>
                  {content.texts.copy40.value}
                  <small>{content.texts.copy41.value}</small>
                </span>
              </a>
              <div className="row">
                <a href="/admission">{content.texts.copy42.value}</a>
                <a href="/contact">{content.texts.copy43.value}</a>
                <a href="/login">{content.texts.copy44.value}</a>
              </div>
            </div>
          </footer>
        </ContentProvider>
      </body>
    </html>
  );
}
