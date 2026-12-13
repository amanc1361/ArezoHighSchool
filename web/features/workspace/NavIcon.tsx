import type { CSSProperties } from "react";
export function NavIcon({
  name,
  style,
}: {
  name: string;
  style?: CSSProperties;
}) {
  const shapes: Record<string, string[]> = {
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
