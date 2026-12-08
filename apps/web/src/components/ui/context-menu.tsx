import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

export type ContextMenuEntry =
  | {
      type?: "item";
      id: string;
      label: string;
      icon?: ReactNode;
      tone?: "default" | "accent" | "destructive";
      disabled?: boolean;
      shortcut?: string;
      onSelect: () => void;
    }
  | {
      type: "separator";
      id: string;
    };

export interface ContextMenuState<T = unknown> {
  open: boolean;
  x: number;
  y: number;
  label: string;
  data: T | null;
  items: ContextMenuEntry[];
}

export function useContextMenu<T = unknown>() {
  const [state, setState] = useState<ContextMenuState<T>>({
    open: false,
    x: 0,
    y: 0,
    label: "Context Menu",
    data: null,
    items: [],
  });
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const openAtPoint = useCallback(
    (
      e: ReactMouseEvent<HTMLElement>,
      label: string,
      data: T,
      items: ContextMenuEntry[]
    ) => {
      e.preventDefault();
      e.stopPropagation();
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      setState({
        open: true,
        x: e.clientX,
        y: e.clientY,
        label,
        data,
        items,
      });
    },
    []
  );

  const openForElement = useCallback(
    (
      triggerEl: HTMLElement,
      label: string,
      data: T,
      items: ContextMenuEntry[]
    ) => {
      returnFocusRef.current = triggerEl;
      const rect = triggerEl.getBoundingClientRect();
      setState({
        open: true,
        x: rect.right,
        y: rect.bottom + 4,
        label,
        data,
        items,
      });
    },
    []
  );

  const close = useCallback((restoreFocus = true) => {
    setState((prev) => (prev.open ? { ...prev, open: false } : prev));
    if (restoreFocus) {
      requestAnimationFrame(() => {
        returnFocusRef.current?.focus({ preventScroll: true });
      });
    }
  }, []);

  return { state, openAtPoint, openForElement, close };
}

export interface ContextMenuSurfaceProps<T = unknown> {
  state: ContextMenuState<T>;
  onClose: (restoreFocus?: boolean) => void;
}

export function ContextMenuSurface<T = unknown>({
  state,
  onClose,
}: ContextMenuSurfaceProps<T>) {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [coords, setCoords] = useState<{ left: number; top: number }>({
    left: state.x,
    top: state.y,
  });

  useLayoutEffect(() => {
    if (!state.open) return;
    const menuEl = menuRef.current as (HTMLDivElement & {
      showPopover?: () => void;
    }) | null;

    if (menuEl && typeof menuEl.showPopover === "function") {
      try {
        if (!menuEl.matches(":popover-open")) {
          menuEl.showPopover();
        }
      } catch {
        // ignore if unsupported
      }
    }

    const pad = 8;
    const width = menuEl?.offsetWidth ?? 210;
    const height = menuEl?.offsetHeight ?? 200;

    const left = Math.min(
      Math.max(pad, state.x > window.innerWidth - width - pad ? state.x - width : state.x),
      Math.max(pad, window.innerWidth - width - pad)
    );
    const top = Math.min(
      Math.max(pad, state.y > window.innerHeight - height - pad ? state.y - height : state.y),
      Math.max(pad, window.innerHeight - height - pad)
    );
    setCoords({ left, top });

    requestAnimationFrame(() => {
      const firstEnabled = itemRefs.current.find((el) => el && !el.disabled);
      firstEnabled?.focus({ preventScroll: true });
    });
  }, [state.open, state.x, state.y]);

  useEffect(() => {
    if (!state.open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (menuRef.current?.contains(target)) return;
      onClose(false);
    };

    const handleScroll = () => {
      onClose(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("scroll", handleScroll, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [onClose, state.open]);

  if (!state.open) return null;

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
      return;
    }
    if (e.key === "Tab") {
      onClose(false);
      return;
    }

    const enabled = itemRefs.current.filter(
      (el): el is HTMLButtonElement => el !== null && !el.disabled
    );
    if (enabled.length === 0) return;

    const current = enabled.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      enabled[(current + 1) % enabled.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      enabled[(current - 1 + enabled.length) % enabled.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      enabled[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      enabled[enabled.length - 1]?.focus();
    }
  };

  let buttonIdx = -1;

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={state.label}
      popover="manual"
      onKeyDown={handleKeyDown}
      style={{
        position: "fixed",
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        right: "auto",
        bottom: "auto",
        margin: 0,
      }}
      className="hm-menu-surface z-50 min-w-[200px] max-w-[260px] rounded-[8px] border border-hm-border bg-hm-surface p-1 shadow-[0_16px_36px_-14px_rgba(23,22,20,0.2)]"
    >
      {state.items.map((entry) => {
        if (entry.type === "separator") {
          return <hr key={entry.id} className="my-1 border-hm-border" />;
        }

        buttonIdx += 1;
        const idx = buttonIdx;

        return (
          <button
            key={entry.id}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            onClick={() => {
              entry.onSelect();
              onClose(true);
            }}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none",
              entry.tone === "destructive"
                ? "text-hm-crimson-ink hover:bg-hm-crimson-tint focus:bg-hm-crimson-tint"
                : entry.tone === "accent"
                  ? "text-hm-accent hover:bg-hm-accent-tint focus:bg-hm-accent-tint font-medium"
                  : "text-hm-ink hover:bg-hm-subtle focus:bg-hm-subtle"
            )}
          >
            {entry.icon && (
              <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                {entry.icon}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
            {entry.shortcut && (
              <span className="shrink-0 font-mono text-[11px] text-hm-ink-muted">
                {entry.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
