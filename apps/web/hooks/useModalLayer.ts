"use client";

import { useEffect, useRef, type RefObject } from "react";

// Open overlays — bottom sheets, full-screen pages, menus — form one stack.
// Only the top one answers Escape and keeps Tab inside itself, so Esc on the
// date picker closes the date picker, not the record form under it as well.
const stack: object[] = [];

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function tabbables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) =>
      !el.closest("[inert]") &&
      // Not in jsdom; there everything counts as visible.
      (typeof el.checkVisibility !== "function" || el.checkVisibility())
  );
}

export interface ModalLayerOptions {
  /** Escape on the top layer. Leave out to ignore Escape (e.g. while saving). */
  onEscape?: () => void;
  /** Focused on open instead of the layer itself (which needs tabIndex={-1}). */
  initialFocus?: RefObject<HTMLElement | null>;
}

/**
 * Makes the element in `ref` a modal layer while `active`: focus moves into it
 * (unless something inside already has it, e.g. an autoFocus field), Tab and
 * Shift+Tab cycle inside it, Escape calls `onEscape` when it is the top layer,
 * and focus goes back to whatever opened it once it closes.
 */
export function useModalLayer(
  active: boolean,
  ref: RefObject<HTMLElement | null>,
  options: ModalLayerOptions = {}
): void {
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  useEffect(() => {
    if (!active) return;
    const token = {};
    stack.push(token);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = ref.current;
    if (node && !node.contains(document.activeElement)) {
      (optionsRef.current.initialFocus?.current ?? node).focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== token) return;
      if (e.key === "Escape") {
        const onEscape = optionsRef.current.onEscape;
        if (!onEscape) return;
        e.preventDefault();
        onEscape();
        return;
      }
      if (e.key !== "Tab" || !node) return;
      const items = tabbables(node);
      const current = document.activeElement;
      if (items.length === 0) {
        e.preventDefault();
        node.focus({ preventScroll: true });
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const inside = current instanceof Node && node.contains(current);
      const wrap = e.shiftKey
        ? !inside || current === first || current === node
        : !inside || current === last;
      if (wrap) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const i = stack.indexOf(token);
      if (i !== -1) stack.splice(i, 1);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [active, ref]);
}
