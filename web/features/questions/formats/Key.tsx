"use client";
import type { components } from "../../identity/schema";
import { FormatFields } from "./Fields";
import { fromVersion } from "../formats";
export function FormatKey({
  value,
}: {
  value: components["schemas"]["QuestionVersion"];
}) {
  if (!value.structuredKey) return null;
  return (
    <details className="question-section">
      <summary>کلید و راهنمای تصحیح</summary>
      <fieldset disabled>
        <legend className="ui-visually-hidden">اطلاعات خصوصی تصحیح</legend>
        <FormatFields
          value={fromVersion(value.content, value.key, value.structuredKey)}
          onChange={() => {}}
        />
      </fieldset>
    </details>
  );
}
