"use client";
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

/**
 * Soft replacement for `location.reload()` inside the workspace.
 *
 * Editors used a document reload after a version conflict (stale), a delete
 * or a discard so the form would remount with fresh server data — a plain
 * `router.refresh()` keeps client state, so the stale form would survive.
 * This boundary refreshes the route and, once the fresh payload is applied,
 * remounts the page subtree (key change, no wrapper element, so existing
 * `.workspace-body > …` selectors keep matching). Scroll position is kept.
 */
const SoftReloadContext = createContext<() => void>(() => {});
export const useSoftReload = () => useContext(SoftReloadContext);

export function SoftReloadBoundary({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [nonce, setNonce] = useState(0);
  const [pending, startTransition] = useTransition();
  const armed = useRef(false);
  const scrollY = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const remount = useCallback(() => {
    if (!armed.current) return;
    armed.current = false;
    if (timer.current) clearTimeout(timer.current);
    setNonce((n) => n + 1);
  }, []);

  const reload = useCallback(() => {
    scrollY.current = window.scrollY;
    armed.current = true;
    startTransition(() => router.refresh());
    // Fallback: if the transition state never flips (cached payload or a
    // failed refresh), still remount so the stale form cannot survive.
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(remount, 4000);
  }, [router, remount]);

  useEffect(() => {
    if (armed.current && !pending) remount();
  }, [pending, remount]);

  useEffect(() => {
    if (nonce > 0) {
      const y = scrollY.current;
      requestAnimationFrame(() => window.scrollTo(0, y));
    }
  }, [nonce]);

  return (
    <SoftReloadContext.Provider value={reload}>
      {nonce === 0 ? children : <Fragment key={nonce}>{children}</Fragment>}
    </SoftReloadContext.Provider>
  );
}
