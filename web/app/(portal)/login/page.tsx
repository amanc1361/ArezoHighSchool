import Link from "next/link";
import { Artwork } from "../../../components/Artwork";
import { listCenters } from "../../../features/identity/server";
export const dynamic = "force-dynamic";
export default async function CenterSelection() {
  const centers = await listCenters();
  return (
    <div className="hero center-selection">
      <section className="stack">
        <h1>مرکز آموزشی خود را انتخاب کنید</h1>
        {centers.map((c) => (
          <article className="card center" key={c.slug}>
            <h2>{c.title}</h2>
            <p>{c.description}</p>
            <Link
              className="button"
              href={"/login/" + encodeURIComponent(c.slug)}
            >
              ورود به {c.title}
            </Link>
          </article>
        ))}
      </section>
      <Artwork />
    </div>
  );
}
