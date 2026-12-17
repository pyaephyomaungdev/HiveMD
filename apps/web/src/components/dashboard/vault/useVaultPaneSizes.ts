import { useState, type RefObject } from "react";
import {
  DEFAULT_LEFT_WIDTH,
  DEFAULT_RIGHT_WIDTH,
  DEFAULT_SPLIT_RATIO,
} from "./vault-shared";

export type VaultResizeKind = "left" | "right" | "split";

/**
 * Widths of the file explorer and inspector panes, and the editor/preview
 * split ratio, with mouse-drag resizing.
 */
export function useVaultPaneSizes(
  editorSplitRef: RefObject<HTMLDivElement | null>
) {
  const [leftWidth, setLeftWidth] = useState(DEFAULT_LEFT_WIDTH);
  const [rightWidth, setRightWidth] = useState(DEFAULT_RIGHT_WIDTH);
  const [splitRatio, setSplitRatio] = useState(DEFAULT_SPLIT_RATIO);

  const startResize = (kind: VaultResizeKind, startX: number) => {
    const startVal =
      kind === "left" ? leftWidth : kind === "right" ? rightWidth : splitRatio;

    const onMove = (ev: MouseEvent) => {
      if (kind === "left") {
        setLeftWidth(Math.min(380, Math.max(180, startVal + (ev.clientX - startX))));
      } else if (kind === "right") {
        setRightWidth(Math.min(380, Math.max(210, startVal - (ev.clientX - startX))));
      } else if (editorSplitRef.current) {
        const rect = editorSplitRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          const pct = ((ev.clientX - rect.left) / rect.width) * 100;
          setSplitRatio(Math.min(75, Math.max(25, Math.round(pct))));
        }
      }
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return {
    leftWidth,
    rightWidth,
    splitRatio,
    startResize,
    resetLeftWidth: () => setLeftWidth(DEFAULT_LEFT_WIDTH),
    resetRightWidth: () => setRightWidth(DEFAULT_RIGHT_WIDTH),
    resetSplitRatio: () => setSplitRatio(DEFAULT_SPLIT_RATIO),
  };
}
