"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * Thin top progress bar for soft navigations. There is deliberately no
 * page-level loading.tsx in the workspace: a skeleton replacing the whole
 * body on every menu click (with React's ~300ms fallback floor) read as a
 * full page refresh. Instead the previous page stays visible, the clicked
 * menu item shows its pending mark, and this bar shows progress until the
 * new route lands.
 */
export function NavProgress() {
  const pathname = usePathname();
  const [active, setActive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setActive(false);
    if (timer.current) clearTimeout(timer.current);
  }, [pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target || link.hasAttribute("download")) return;
      const target = new URL(link.href, location.origin);
      if (target.origin !== location.origin) return;
      if (!target.pathname.startsWith("/workspace/")) return;
      if (target.pathname === location.pathname && !target.search) return;
      setActive(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setActive(false), 8000);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return (
    <div className="perf-nav-progress" data-active={active || undefined} aria-hidden="true">
      <span />
    </div>
  );
}
