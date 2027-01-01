import Link from "next/link";
import { notFound } from "next/navigation";
import Image from "next/image";
import type { SiteContent } from "./content";
import { brands, scopedHref, type Brand } from "./brands";
import {
  Showcase,
  Gallery,
  ArtDetail,
} from "./Gallery";
import { ContactDetails } from "./ContactDetails";
import { Contact } from "./Contact";
import { Icon, type IconName } from "./Icon";
import { HomeSections } from "./HomeSections";
type Card = [string, string, string, string?, IconName?];
function Cards({ rows,brand }: { rows: Card[];brand:Brand }) {
  return (
    <div className="grid">
      {rows.map(([t, d, href, tint, icon]) => (
        <Link prefetch={false} key={href} href={scopedHref(brand,href.replace(/^\/arezo(?=\/|$)/,"").replace(/^\/login\/school$/,"/login")||"/")} className={"card card-link " + (tint || "")}>
          <span className="feature-icon" aria-hidden>
            <Icon name={icon || "book"} />
          </span>
          <h3>{t}</h3>
          <p className="muted">{d}</p>
        </Link>
      ))}
    </div>
  );
}
function Page({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="inner">
      <div className="pagehead">
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </div>
      {children}
    </div>
  );
}
function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
export function SchoolContent({path,content,brand=brands.arezo}:{path:string[];content:SiteContent;brand?:Brand}) {
  const {works,programs,events}=content;
  const featured=works[2]??works[0],aboutImage=works[4]??works[0];
  if (path.length === 2) {
    const [kind, id] = path;
    if (!/^\d+$/.test(id) || String(Number(id)) !== id) notFound();
    const i = Number(id);
    if (kind === "art" && works[i])
      return (
        <Page
          title={works[i].title}
          description={content.texts.copy45.value + works[i].category}
        >
          <ArtDetail index={i} />
        </Page>
      );
    if (kind === "program" && programs[i]) {
      const p = programs[i];
      return (
        <Page title={p.title} description={content.texts.copy46.value}>
          <div className="split">
            <img
              className="cover"
              src={works[p.art].image}
              alt={works[p.art].title}
            />
            <Panel title={content.texts.copy47.value}>
              <p>{p.description}</p>
              <p>{content.texts.copy48.value}</p>
              <Link prefetch={false} className="btn primary" href={brand.root+"/admission"}>
                {content.texts.copy49.value}
              </Link>
            </Panel>
          </div>
        </Page>
      );
    }
    if (kind === "event" && events[i]) {
      const e = events[i];
      return (
        <Page title={e.title} description={content.texts.copy50.value}>
          <Panel title={content.texts.copy51.value}>
            <p>{e.description}</p>
            <Link prefetch={false} className="btn primary" href={scopedHref(brand,e.href)}>
              {content.texts.copy52.value}
            </Link>
          </Panel>
        </Page>
      );
    }
    notFound();
  }
  if (path.length > 1) notFound();
  switch (path[0]) {
    case undefined:
      return (
        <>
          <div className="wrap">
            <Showcase />
          </div>
          <HomeSections content={content} />
          <section className="inner section">
            <h2>{content.texts.copy53.value}</h2>
            <Cards brand={brand}
              rows={[
                [
                  content.texts.copy54.value,
                  content.texts.copy55.value,
                  "/arezo/programs",
                  "tint",
                  "gallery",
                ],
                [
                  content.texts.copy56.value,
                  content.texts.copy57.value,
                  "/login/school",
                  "blue-tint",
                  "exam",
                ],
                [
                  content.texts.copy58.value,
                  content.texts.copy59.value,
                  "/arezo/admission",
                  "yellow-tint",
                  "user",
                ],
              ]}
            />
          </section>
          <section className="band">
            <div className="inner split">
              <div>
                <h2>{content.texts.copy60.value}</h2>
                <p className="muted">{content.texts.copy61.value}</p>
                <Link prefetch={false} className="btn primary" href={brand.root+"/about"}>
                  {content.texts.copy62.value}
                </Link>
              </div>
              {featured&&<Image
                className="cover"
                src={featured.image}
                alt={featured.title}
                width={720} height={576} sizes="(max-width: 750px) calc(100vw - 40px), 50vw"
                unoptimized={!featured.image.startsWith("/assets/")}
              />}
            </div>
          </section>
        </>
      );
    case "gallery":
      return (
        <Page
          title={content.texts.copy63.value}
          description={content.texts.copy64.value}
        >
          <Gallery />
        </Page>
      );
    case "news":
      return (
        <Page
          title={content.texts.copy65.value}
          description={content.texts.copy66.value}
        >
          <Cards brand={brand}
            rows={(content.news?.filter((x) => x.published).length
              ? content.news.filter((x) => x.published).map((x, i) => [x.title, (x.date ? x.date + " · " : "") + x.description, x.href || "/arezo/news", i === 0 ? "tint" : ""] as Card)
              : events.map((e, i) => [e.title, e.description, "/arezo/event/" + i, i === 0 ? "tint" : ""] as Card))}
          />
        </Page>
      );
    case "programs":
      return (
        <Page
          title={content.texts.copy67.value}
          description={content.texts.copy68.value}
        >
          <div className="artgrid">
            {programs.map((p, i) => (
              <Link prefetch={false}
                key={p.title}
                href={brand.root+"/program/"+i}
                className="artcard card-link"
              >
                <Image src={works[p.art].image} alt={works[p.art].title} width={640} height={560} sizes="(max-width: 750px) calc(50vw - 26px), 33vw" loading="lazy" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test(works[p.art].image)} />
                <div className="art-info">
                  <h3>{p.title}</h3>
                  <p>{p.description}</p>
                </div>
              </Link>
            ))}
          </div>
        </Page>
      );
    case "about":
      return (
        <Page
          title={content.texts.copy69.value}
          description={content.texts.copy70.value}
        >
          <div className="split">
            <div className="card tint">
              <h2>{content.texts.copy71.value}</h2>
              <p>{content.texts.copy72.value}</p>
              <Link prefetch={false} className="btn primary" href={brand.root+"/programs"}>
                {content.texts.copy73.value}
              </Link>
            </div>
            {aboutImage&&<Image className="cover" src={aboutImage.image} alt={aboutImage.title} width={720} height={576} sizes="(max-width: 750px) calc(100vw - 40px), 50vw" unoptimized={!/\/assets\/.*\.(webp|png|jpe?g)$/.test(aboutImage.image)} />}
          </div>
          <div className="section">
            <Cards brand={brand}
              rows={[
                [
                  content.texts.copy74.value,
                  content.texts.copy75.value,
                  "/arezo/gallery",
                ],
                [
                  content.texts.copy76.value,
                  content.texts.copy77.value,
                  "/login/school",
                ],
                [
                  content.texts.copy78.value,
                  content.texts.copy79.value,
                  "/arezo/admission",
                ],
              ]}
            />
          </div>
        </Page>
      );
    case "admission":
      return (
        <Page
          title={content.texts.copy80.value}
          description={content.texts.copy81.value}
        >
          <div className="grid">
            {[
              [content.texts.copy82.value, content.texts.copy83.value],
              [content.texts.copy84.value, content.texts.copy85.value],
              [content.texts.copy86.value, content.texts.copy87.value],
            ].map(([t, d]) => (
              <Panel key={t} title={t}>
                <p>{d}</p>
              </Panel>
            ))}
          </div>
          <div className="section">
            <Link prefetch={false} className="btn primary" href={brand.root+"/contact"}>
              {content.texts.copy88.value}
            </Link>
          </div>
        </Page>
      );
    case "contact":
      return (
        <Page
          title={content.texts.copy89.value}
          description={content.texts.copy90.value}
        >
          <div className="split">
            <Panel title={content.texts.copy91.value}>
              <Contact />
            </Panel>
            <Panel title={content.texts.copy92.value}>
              <ContactDetails/>
              <Link prefetch={false} className="btn outline" href={brand.root+"/admission"}>
                {content.texts.copy94.value}
              </Link>
            </Panel>
          </div>
        </Page>
      );
    default:
      notFound();
  }
}
