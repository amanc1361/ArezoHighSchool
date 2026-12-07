"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { DialogPortal } from "./DialogPortal";
// Native modal semantics, focus containment and top-layer pickers; body scroll
// stays in place and focus returns to the cell that opened the editor.
function Surface({
  children,
  label,
  className,
  onRequestClose,
}: {
  children: ReactNode;
  label: string;
  className: string;
  onRequestClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const opener =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
      overflow = document.documentElement.style.overflow;
    node.showModal();
    document.documentElement.style.overflow = "hidden";
    node
      .querySelector<HTMLElement>("[data-modal-heading]")
      ?.focus({ preventScroll: true });
    return () => {
      node.close();
      document.documentElement.style.overflow = overflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={className}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onRequestClose();
      }}
    >
      {children}
    </dialog>
  );
}
export function ModalSurface(props: {
  children: ReactNode;
  label: string;
  className: string;
  onRequestClose: () => void;
}) {
  return (
    <DialogPortal>
      <Surface {...props} />
    </DialogPortal>
  );
}
