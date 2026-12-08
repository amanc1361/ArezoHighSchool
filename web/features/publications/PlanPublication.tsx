"use client";
import { useId, useState } from "react";
import { Occurrences } from "../weekly/Occurrences";
import type { Pattern } from "../weekly/types";
import { PublishForm } from "./PublishForm";
import styles from "./plan-publication.module.css";

export function PlanPublication({
  center,
  planId,
  revision,
  pattern,
  dirty,
  canPublish,
}: {
  center: string;
  planId: string;
  revision: number;
  pattern: Pattern;
  dirty: boolean;
  canPublish: boolean;
}) {
  const [mode, setMode] = useState<"preview" | "publish">("preview");
  const id = useId();
  return (
    <div className={styles.workspace}>
      <div
        className={styles.modes}
        role="group"
        aria-label="پیش‌نمایش یا انتشار برنامه"
      >
        <button
          type="button"
          aria-pressed={mode === "preview"}
          aria-controls={id + "-preview"}
          onClick={() => setMode("preview")}
        >
          پیش‌نمایش جلسات
        </button>
        {canPublish && (
          <button
            type="button"
            aria-pressed={mode === "publish"}
            aria-controls={id + "-publish"}
            onClick={() => setMode("publish")}
          >
            انتشار برنامه
          </button>
        )}
        <span>
          {mode === "preview"
            ? "بدون ایجاد جلسه یا رزرو منابع"
            : "بررسی همهٔ جلسات پیش از ثبت قطعی"}
        </span>
      </div>
      <div hidden={mode !== "preview"} id={id + "-preview"}>
        <Occurrences
          center={center}
          id={planId}
          revision={revision}
          pattern={pattern}
          dirty={dirty}
        />
      </div>
      {canPublish && (
        <div hidden={mode !== "publish"} id={id + "-publish"}>
          <PublishForm
            center={center}
            planId={planId}
            revision={revision}
            pattern={pattern}
            dirty={dirty}
          />
        </div>
      )}
    </div>
  );
}
