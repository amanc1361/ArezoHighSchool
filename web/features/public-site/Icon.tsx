const paths = {
  gallery: "M3 4h18v16H3z M3 16l5-5 4 4 3-3 6 6 M16 8h.01",
  book: "M12 6v15m0-15C8 3 4 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-2-1-6-1-10 2Z",
  exam: "M6 3h12v18H6z M9 8h6m-6 4h6m-6 4h4",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 5 0 0 1 16 0v2",
  calendar: "M3 6h18v15H3z M7 3v5m10-5v5M3 10h18",
  menu: "M3 6h18M3 12h18M3 18h18",
};
export type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
