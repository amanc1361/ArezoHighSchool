"use client";
import Link from "next/link";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";

// Keep only navigation locations in this mounted workspace. Nothing survives
// logout, a new workspace, or a full reload under another account.
const Locations = createContext<Map<string, string> | null>(null);
export function ListNavigation({ root, children }: { root: string; children: ReactNode }) {
  const locations = useRef(new Map<string, string>());
  useEffect(() => {
    const remember = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target || link.hasAttribute("download")) return;
      const target = new URL(link.href, location.origin);
      if (target.origin !== location.origin || !target.pathname.startsWith(root + "/")) return;
      locations.current.set(location.pathname, location.pathname + location.search);
    };
    document.addEventListener("click", remember, true);
    return () => { document.removeEventListener("click", remember, true); locations.current.clear(); };
  }, [root]);
  return <Locations.Provider value={locations.current}>{children}</Locations.Provider>;
}
export function ListBackLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const locations = useContext(Locations);
  usePathname();
  // Restore filters only when all explicit scope/tab parameters still match.
  const [path, fragment] = href.split("#", 2);
  const [pathname, query] = path.split("?", 2);
  const saved = locations?.get(pathname);
  const previous = new URLSearchParams(saved?.split("?", 2)[1] || "");
  const required = new URLSearchParams(query || "");
  const compatible = [...required].every(([key, value]) => previous.get(key) === value);
  const destination = saved && compatible ? saved + (fragment ? "#" + fragment : "") : href;
  return <Link href={destination} className={className}>{children}</Link>;
}
