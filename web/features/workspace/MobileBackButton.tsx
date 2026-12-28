"use client";
import { usePathname, useRouter } from "next/navigation";

/**
 * Mobile-only back button for sub-pages. Top-level destinations (the items
 * in the navigation) and the workspace home get no back button, matching
 * standard mobile design. Falls back to the workspace home when there is
 * no in-app history to return to.
 */
export function MobileBackButton({
  homeHref,
  topLevelHrefs,
}: {
  homeHref: string;
  topLevelHrefs: string[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  if (!pathname || pathname === homeHref || topLevelHrefs.includes(pathname)) {
    return null;
  }
  return (
    <button
      type="button"
      className="workspace-mobile-back"
      aria-label="بازگشت به صفحهٔ قبل"
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push(homeHref);
      }}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {/* RTL: back points to the inline-start side (right). Icon only. */}
        <path d="m9 5 7 7-7 7" />
      </svg>
    </button>
  );
}
