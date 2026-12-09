"use client";
import { useRef } from "react";
import { DialogPortal } from "../../components/overlays/DialogPortal";
import type { components } from "../identity/schema";
export function ReferencePreview({
  value,
  center,
  imageBase,
}: {
  value: components["schemas"]["QuestionReferenceSnapshot"];
  center: string;
  imageBase?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image =
    (imageBase ||
      `/api/centers/${encodeURIComponent(center)}/questions/images/`) +
    value.imageId;
  return (
    <section className="question-shared-reference" aria-label="مرجع مشترک سؤال">
      <h4>{value.title}</h4>
      <small>نسخهٔ {value.version.toLocaleString("fa")}</small>
      {value.text && <p className="question-reference-text">{value.text}</p>}
      {value.imageId && (
        <>
          <button
            type="button"
            className="question-image-trigger"
            onClick={() => dialog.current?.showModal()}
            aria-label="بزرگ‌نمایی تصویر مرجع مشترک"
          >
            <img src={image} alt={value.alt} />
          </button>
          <DialogPortal>
            <dialog ref={dialog} className="question-image-dialog">
              <button type="button" onClick={() => dialog.current?.close()}>
                بستن تصویر مرجع
              </button>
              <img src={image} alt={value.alt} />
            </dialog>
          </DialogPortal>
        </>
      )}
      {value.source && <p className="question-help">منبع: {value.source}</p>}
    </section>
  );
}
