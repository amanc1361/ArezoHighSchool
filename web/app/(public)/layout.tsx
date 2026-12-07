import { cookies } from "next/headers";
import "../../features/public-site/site.css";
import { Header } from "../../features/public-site/Header";
import { siteDocument } from "../../features/public-site/server";
import { ContentProvider } from "../../features/public-site/ContentProvider";
export async function generateMetadata() {
  const { content } = await siteDocument();
  return { title: content.texts.copy39.value };
}
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { content } = await siteDocument();
  return (
    <html dir="rtl" lang="fa">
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
                <img src={content.branding.logo} alt="" />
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
