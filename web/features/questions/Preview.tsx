"use client";
import { ReferencePreview } from "./ReferencePreview";
import { FormatPreview } from "./formats/Preview";
import { DialogPortal } from "../../components/overlays/DialogPortal";
import { useRef } from "react";
import type { components } from "../identity/schema";
export function QuestionPreview({
  content,
  center,
  mobile = false,
  imageBase,
}: {
  content: Pick<
    components["schemas"]["QuestionContent"],
    | "prompt"
    | "choices"
    | "imageId"
    | "alt"
    | "points100"
    | "kind"
    | "body"
    | "reference"
  >;
  center: string;
  mobile?: boolean;
  imageBase?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = imageBase
    ? imageBase + content.imageId
    : "/api/centers/" +
      encodeURIComponent(center) +
      "/questions/images/" +
      content.imageId;
  return (
    <section
      className={"question-preview " + (mobile ? "mobile-preview" : "")}
      aria-label="پیش‌نمایش صورت سؤال"
    >
      <div className="question-preview-caption">
        <span>پیش‌نمایش داوطلب</span>
        <strong>{(content.points100 / 100).toLocaleString("fa")} نمره</strong>
      </div>
      {content.reference && (
        <ReferencePreview
          value={content.reference}
          center={center}
          imageBase={imageBase}
        />
      )}
      {content.imageId && (
        <>
          <button
            type="button"
            className="question-image-trigger"
            onClick={() => dialog.current?.showModal()}
            aria-label="بزرگ‌نمایی تصویر"
          >
            <img src={image} alt={content.alt || "تصویر مرجع سؤال"} />
            <span>بزرگ‌نمایی تصویر ↗</span>
          </button>
          <DialogPortal>
            <dialog ref={dialog} className="question-image-dialog">
              <button type="button" onClick={() => dialog.current?.close()}>
                بستن تصویر
              </button>
              <img src={image} alt={content.alt} />
            </dialog>
          </DialogPortal>
        </>
      )}
      <h3>{content.prompt || "صورت سؤال در این قسمت نمایش داده می‌شود."}</h3>
      {content.kind && content.body ? (
        <FormatPreview kind={content.kind} body={content.body} />
      ) : (
        <ol>
          {content.choices.map((choice, i) => (
            <li key={i}>
              <span>{(i + 1).toLocaleString("fa")}</span>
              <p>{choice || "متن گزینه"}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
