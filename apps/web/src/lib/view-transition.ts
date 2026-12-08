import { flushSync } from "react-dom";

/**
 * Wraps SPA view transitions in `document.startViewTransition` when supported
 * and programmatically routes focus to the revealed view heading after completion.
 */
export function runViewTransition(
  update: () => void,
  focusTargetId?: string
): void {
  const routeFocus = () => {
    if (!focusTargetId) return;
    requestAnimationFrame(() => {
      document.getElementById(focusTargetId)?.focus();
    });
  };

  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };

  if (!doc.startViewTransition) {
    update();
    routeFocus();
    return;
  }

  const transition = doc.startViewTransition(() => {
    flushSync(update);
  });

  void transition.finished.finally(() => {
    routeFocus();
  });
}
