"use client";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import "./popover.css";
/** Native top layer keeps the panel above modal dialogs without changing layout. */
export function AnchoredPopover({
  open,
  anchor,
  onClose,
  children,
  className = "",
  label,
  matchWidth = false,
  focusSelector,
  returnFocus,
}: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  label: string;
  matchWidth?: boolean;
  focusSelector?: string;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const panel = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = panel.current,
      trigger = anchor.current;
    if (!open || !el || !trigger) return;
    let frame = 0;
    const position = () => {
      const r = trigger.getBoundingClientRect(),
        viewportTop = window.visualViewport?.offsetTop ?? 0,
        viewportHeight = window.visualViewport?.height ?? innerHeight,
        width = Math.min(
          matchWidth ? Math.max(r.width, 280) : 340,
          innerWidth - 24,
        ),
        below = viewportTop + viewportHeight - r.bottom - 12,
        above = r.top - viewportTop - 12;
      const up = below < 380 && above > below;
      el.style.width = width + "px";
      el.style.maxHeight =
        Math.min(440, Math.max(180, up ? above : below)) + "px";
      el.style.left =
        Math.max(12, Math.min(innerWidth - width - 12, r.right - width)) + "px";
      el.style.top =
        (up
          ? Math.max(
              12,
              r.top -
                Math.min(el.scrollHeight, parseFloat(el.style.maxHeight)) -
                8,
            )
          : r.bottom + 8) + "px";
    };
    el.showPopover();
    position();
    frame = requestAnimationFrame(() => {
      position();
      const focus = el.querySelector<HTMLElement>(
        focusSelector || "input,button",
      );
      focus?.focus({ preventScroll: true });
    });
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    document.addEventListener("scroll", update, true);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    const visibility = new IntersectionObserver((entries) => {
      if (entries[0] && !entries[0].isIntersecting) close.current();
    });
    visibility.observe(trigger);
    const toggle = (e: Event) => {
      if ((e as ToggleEvent).newState === "closed") close.current();
    };
    el.addEventListener("toggle", toggle);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      visibility.disconnect();
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      document.removeEventListener("scroll", update, true);
      el.removeEventListener("toggle", toggle);
      if (el.matches(":popover-open")) el.hidePopover();
    };
  }, [open, anchor, matchWidth, focusSelector]);
  return open ? (
    <div
      ref={panel}
      popover="auto"
      role="region"
      aria-label={label}
      className={"ui-popover " + className}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          (returnFocus ?? anchor).current?.focus({ preventScroll: true });
        }
      }}
    >
      {children}
    </div>
  ) : null;
}
