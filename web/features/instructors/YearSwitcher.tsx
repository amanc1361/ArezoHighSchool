"use client";
import { useRouter } from "next/navigation";
import type { Year } from "../education/types";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
export function YearSwitcher({
  center,
  current,
  basePath = "/instructors",
  endpoint,
}: {
  center: string;
  current?: Pick<Year, "id" | "title" | "active">;
  endpoint?: string;
  basePath?: string;
}) {
  const router = useRouter();
  return (
    <div className="workspace-year-picker">
      <AsyncRecordPicker<Year>
        label="سال تحصیلی"
        hideLabel
        value={current?.id || ""}
        selectedTitle={current?.title}
        endpoint={
          endpoint ??
          "/api/centers/" + encodeURIComponent(center) + "/education/years"
        }
        allowInactive
        onChange={(year) =>
          router.push(
            "/workspace/" +
              encodeURIComponent(center) +
              basePath +
              "?year=" +
              year.id,
          )
        }
      />
    </div>
  );
}
