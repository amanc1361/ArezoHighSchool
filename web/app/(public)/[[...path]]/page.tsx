import { notFound } from "next/navigation";
import Image from "next/image";
import { siteDocument } from "../../../features/public-site/server";
import {
  Showcase,
  Gallery,
  ArtDetail,
} from "../../../features/public-site/Gallery";
import { Contact } from "../../../features/public-site/Contact";
import { Icon, type IconName } from "../../../features/public-site/Icon";
type Card = [string, string, string, string?, IconName?];
function Cards({ rows }: { rows: Card[] }) {
  return (
    <div className="grid">
      {rows.map(([t, d, href, tint, icon]) => (
        <a key={href} href={href} className={"card card-link " + (tint || "")}>
          <span className="feature-icon" aria-hidden>
            <Icon name={icon || "book"} />
          </span>
          <h3>{t}</h3>
          <p className="muted">{d}</p>
        </a>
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
export default async function PublicPage({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const { content } = await siteDocument();
  const { works, programs, events } = content;
  const path = (await params).path || [];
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
              <a className="btn primary" href="/admission">
                {content.texts.copy49.value}
              </a>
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
            <a className="btn primary" href={e.href}>
              {content.texts.copy52.value}
            </a>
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
          <section className="inner section">
            <h2>{content.texts.copy53.value}</h2>
            <Cards
              rows={[
                [
                  content.texts.copy54.value,
                  content.texts.copy55.value,
                  "/programs",
                  "tint",
                  "gallery",
                ],
                [
                  content.texts.copy56.value,
                  content.texts.copy57.value,
                  "/login",
                  "blue-tint",
                  "exam",
                ],
                [
                  content.texts.copy58.value,
                  content.texts.copy59.value,
                  "/admission",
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
                <a className="btn primary" href="/about">
                  {content.texts.copy62.value}
                </a>
              </div>
              <Image
                className="cover"
                src={works[2].image}
                alt={works[2].title}
                width={720} height={576} sizes="(max-width: 750px) calc(100vw - 40px), 50vw"
                unoptimized={!works[2].image.startsWith("/assets/")}
              />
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
          <Cards
            rows={events.map((e, i) => [
              e.title,
              e.description,
              "/event/" + i,
              i === 0 ? "tint" : "",
            ])}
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
              <a
                key={p.title}
                href={"/program/" + i}
                className="artcard card-link"
              >
                <img src={works[p.art].image} alt={works[p.art].title} width="640" height="560" loading="lazy" />
                <div className="art-info">
                  <h3>{p.title}</h3>
                  <p>{p.description}</p>
                </div>
              </a>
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
              <a className="btn primary" href="/programs">
                {content.texts.copy73.value}
              </a>
            </div>
            <img className="cover" src={works[4].image} alt={works[4].title} />
          </div>
          <div className="section">
            <Cards
              rows={[
                [
                  content.texts.copy74.value,
                  content.texts.copy75.value,
                  "/gallery",
                ],
                [
                  content.texts.copy76.value,
                  content.texts.copy77.value,
                  "/login",
                ],
                [
                  content.texts.copy78.value,
                  content.texts.copy79.value,
                  "/admission",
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
            <a className="btn primary" href="/contact">
              {content.texts.copy88.value}
            </a>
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
              <p className="muted">{content.texts.copy93.value}</p>
              <a className="btn outline" href="/admission">
                {content.texts.copy94.value}
              </a>
            </Panel>
          </div>
        </Page>
      );
    default:
      notFound();
  }
}
