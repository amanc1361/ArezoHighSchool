import type { CSSProperties } from "react";
export function NavIcon({
  name,
  style,
}: {
  name: string;
  style?: CSSProperties;
}) {
  const shapes: Record<string, string[]> = {
    dashboard: ["M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"],
    key: ["M15 3a6 6 0 0 0-5.7 8L3 17.3V21h4v-3h3v-3l1.8-1.8A6 6 0 1 0 15 3Z","M16 8h.01"],
    external: ["M13 4h7v7m0-7L10 14","M20 14v6H4V4h6"],
    center: ["m3 9 9-6 9 6v12H3zM9 21v-7h6v7","M12 9h.01"],
    logout: ["M10 4H4v16h6M10 12h11m-4-4 4 4-4 4"],
    bars: ["M5 20V12M12 20V4M19 20V9"],
    attended: ["M3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2","M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8","m16 10 2 2 4-4"],
    absent: ["M3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2","M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8","m17 6 5 5m0-5-5 5"],
    bell: ["M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6","M10 20a2 2 0 0 0 4 0"],
    clock: ["M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20","M12 6v6h4"],
    notebook: ["M14 3H5v18h14v-8M2 7h5M2 12h5M2 17h5","m11 14 1-4 7-7 3 3-7 7-4 1Z"],
    checked: ["M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2","M7 2v5m10-5v5M3 10h18m-12 5 2 2 4-4"],
    references: ["M5 4h13v16H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z", "M7 4v16m3-11h5m-5 4h5","M18 7h3v15H7v-2"],
    word: ["M6 3h8l4 4v14H6z", "M14 3v5h4", "m8.5 12 1.5 5 2-4 2 4 1.5-5"],
    search: ["M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14", "m15 15 6 6"],
    home: ["m3 10 9-7 9 7", "M5 9v12h14V9", "M9 21v-8h6v8"],
    users: [
      "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
      "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
      "M17 4a4 4 0 0 1 0 8",
      "M22 21v-2a4 4 0 0 0-3-3.87",
    ],
    education: [
      "m2 8 10-5 10 5-10 5L2 8Z",
      "M6 10v7c4 3 8 3 12 0v-7",
      "M22 8v7",
    ],
    students: [
      "M4 20h16",
      "M6 20v-6h12v6",
      "M12 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    ],
    exam: ["M8 3h12v18H4V7", "M8 3v4H4", "m8 13 2 2 4-4", "M8 18h8"],
    settings: [
      "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
      "M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
    ],
    calendar: [
      "M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2Z",
      "M7 2v6m10-6v6M3 11h18",
      "M7 15h2m4 0h2m-8 3h2",
    ],
    folder: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"],
    video: ["M3 7h12v10H3z","m15 10 6-3v10l-6-3"],
    message: ["M4 5h16v11H9l-5 4Z","M8 9h8M8 12h5"],
    card: ["M3 6h18v12H3z","M3 10h18M7 15h4"],
    shield: ["M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6Z","m9 12 2 2 4-4"],
    backup: ["M12 3v10m0 0 4-4m-4 4-4-4","M4 17v3h16v-3"],
    site: ["M4 4h16v16H4z","M4 9h16M8 6.5h.01M11 6.5h.01"],
    trash: ["M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6m4-6v6"],
    question: ["M5 4h14v16H5z","M9.5 9a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.7-.9 1.7","M12 17h.01"],
    award: ["M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12","m8.5 14-2 7 5.5-3 5.5 3-2-7"],
    more: ["M5 12h.01M12 12h.01M19 12h.01"],
    user: ["M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8","M5 21v-1a7 7 0 0 1 14 0v1"],
    wallet: ["M4 7h16v12H4z","M4 7V5h13v2","M16 13h.01"],
    chart: ["M4 20V10M10 20V4M16 20v-7M22 20H2"],
    book: ["M5 4h14v16H5z","M9 4v16"],
    lock: ["M6 11h12v10H6z","M9 11V8a3 3 0 0 1 6 0v3"],
    chevron: ["m9 6 6 6-6 6"],
  };
  const paths = shapes[name] || shapes.education;
  return (
    <svg
      className="workspace-nav-icon"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={style}
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
