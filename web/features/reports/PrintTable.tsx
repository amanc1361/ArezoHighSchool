import type { ReactNode } from "react";
export function PrintTable({
  caption,
  headings,
  rows,
}: {
  caption: string;
  headings: string[];
  rows: { id: string; cells: ReactNode[] }[];
}) {
  return (
    <table className="education-print-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {headings.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            {row.cells.map((cell, i) => (
              <td key={i} data-label={headings[i]}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
