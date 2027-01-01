import localFont from "next/font/local";

/**
 * Vazir variable font, self-hosted. next/font preloads it, serves it from
 * the static bundle with a hashed name and adds a metric-adjusted fallback
 * so first paint does not shift text (the old hand-written @font-face had
 * no preload). The file stays in public/assets for the design mockups.
 */
export const vazir = localFont({
  src: "../public/assets/vazir.woff2",
  variable: "--font-vazir",
  weight: "100 900",
  display: "swap",
  fallback: ["Tahoma", "sans-serif"],
});
