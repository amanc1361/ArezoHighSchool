"use client";
import { useState } from "react";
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
      <div className="top-purple-band" />
      <section
        className="wrap identity-row"
        aria-label={content.texts.copy2.value}
      >
        <div className="identity-copy">
          <p className="identity-slogan">{content.texts.copy3.value}</p>
          <p className="identity-subtitle">{content.texts.copy4.value}</p>
        </div>
        <h1 className="identity-logo">
          <a href="/">
            <img
              src={content.branding.identity}
              alt={content.texts.copy5.value}
              width="880"
              height="432"
            />
          </a>
        </h1>
      </section>
      <header className="wrap nav">
        <nav
          id="public-nav"
          className={"navlinks " + (open ? "open" : "")}
          aria-label={content.texts.copy6.value}
        >
          {navigation.map(([href, title]) => (
            <a
              key={href}
              href={href}
              className={current === href ? "active" : ""}
              aria-current={current === href ? "page" : undefined}
            >
              {title}
            </a>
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
          <a className="btn primary" href="/login">
            <Icon name="user" /> {content.texts.copy8.value}
          </a>
        </div>
      </header>
    </>
  );
}
