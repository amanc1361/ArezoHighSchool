"use client";
import { useEffect } from "react";
export function useUnsavedChanges(
  dirty: boolean,
  onBlocked: (message: string) => void,
) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      const a =
        e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (a && !a.hasAttribute("download")) {
        e.preventDefault();
        e.stopPropagation();
        onBlocked("پیش از خروج، تغییرات را ثبت یا از آن‌ها صرف‌نظر کنید.");
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, onBlocked]);
}
