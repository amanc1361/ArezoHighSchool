"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";
import { useSiteContent } from "./ContentProvider";
export function Header() {
  const content = useSiteContent();
  const { navigation } = content;
  const [open, setOpen] = useState(false);
  const current = usePathname();
  return (
    <>
      <a className="skip" href="#main">
        {content.texts.copy1.value}
      </a>
      <header className="wrap nav">
        <Link className="brand" href="/" aria-label={content.texts.copy39.value}>
          <Image src={content.branding.logo} alt="" width={52} height={52} sizes="52px" unoptimized={!content.branding.logo.startsWith("/assets/")} />
          <span>{content.texts.copy39.value}<small>{content.texts.copy41.value}</small></span>
        </Link>
        <nav
          onKeyDown={(event) => { if (event.key === "Escape") { setOpen(false); document.querySelector<HTMLButtonElement>(".menu")?.focus(); } }}
          id="public-nav"
          className={"navlinks " + (open ? "open" : "")}
          aria-label={content.texts.copy6.value}
        >
          {navigation.map(([href, title]) => (
            <Link
              key={href}
              href={href}
              className={current === href ? "active" : ""}
              aria-current={current === href ? "page" : undefined}
            >
              {title}
            </Link>
          ))}
        </nav>
        <div className="row">
          <button
            className="round menu"
            aria-label={content.texts.copy7.value}
            aria-expanded={open}
            aria-controls="public-nav"
            onClick={() => setOpen(!open)}
          >
            <Icon name="menu" />
          </button>
          <Link className="btn primary" href="/login">
            <Icon name="user" /> {content.texts.copy8.value}
          </Link>
        </div>
      </header>
    </>
  );
}
