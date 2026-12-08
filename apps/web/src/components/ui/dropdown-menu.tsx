import { Check, ChevronDown } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";
import { ScrollArea } from "@/components/ui/scroll-area";

export interface DropdownOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  mono?: boolean;
}

export interface DropdownSelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly DropdownOption<T>[];
  ariaLabel: string;
  className?: string;
  triggerClassName?: string;
  placeholder?: string;
  size?: "sm" | "md";
}

export function DropdownSelect<T extends string = string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  triggerClassName,
  placeholder = "Select...",
  size = "sm",
}: DropdownSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    minWidth: number;
  }>({ top: 0, left: 0, minWidth: 180 });

  const triggerId = useId();
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectedOption = options.find((o) => o.value === value);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuEl = menuRef.current;
    const menuRect = menuEl?.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, menuRect?.width || menuEl?.offsetWidth || 200);
    const menuHeight =
      menuRect?.height || menuEl?.offsetHeight || Math.min(options.length * 40 + 12, 260);
    const pad = 8;

    const spaceBelow = window.innerHeight - rect.bottom - pad;
    const openAbove = spaceBelow < menuHeight && rect.top - pad > spaceBelow;
    const top = openAbove
      ? Math.max(pad, rect.top - menuHeight - 6)
      : Math.min(window.innerHeight - menuHeight - pad, rect.bottom + 6);

    const left = Math.min(
      Math.max(pad, rect.left),
      Math.max(pad, window.innerWidth - menuWidth - pad)
    );

    setCoords({
      top,
      left,
      minWidth: Math.max(rect.width, 180),
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    const menuEl = menuRef.current as (HTMLDivElement & {
      showPopover?: () => void;
    }) | null;
    if (menuEl && typeof menuEl.showPopover === "function") {
      try {
        if (!menuEl.matches(":popover-open")) {
          menuEl.showPopover();
        }
      } catch {
        // Fallback to fixed positioning when popover is unsupported or already open
      }
    }
    updatePosition();
    const selectedIndex = Math.max(
      0,
      options.findIndex((o) => o.value === value)
    );
    requestAnimationFrame(() => {
      itemRefs.current[selectedIndex]?.focus({ preventScroll: true });
    });
  }, [open, options, updatePosition, value]);

  const closeMenu = useCallback((restoreFocus = true) => {
    const menuEl = menuRef.current as (HTMLDivElement & {
      hidePopover?: () => void;
    }) | null;
    if (menuEl && typeof menuEl.hidePopover === "function") {
      try {
        if (menuEl.matches(":popover-open")) {
          menuEl.hidePopover();
        }
      } catch {
        // ignore
      }
    }
    setOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus({ preventScroll: true });
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false);
    };

    const onResizeOrScroll = () => {
      updatePosition();
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [closeMenu, open, updatePosition]);

  const handleTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
    }
  };

  const handleMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }
    if (e.key === "Tab") {
      closeMenu(false);
      return;
    }

    const enabledItems = itemRefs.current.filter(
      (el): el is HTMLButtonElement => el !== null && !el.disabled
    );
    if (enabledItems.length === 0) return;

    const currentIndex = enabledItems.indexOf(
      document.activeElement as HTMLButtonElement
    );

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = enabledItems[(currentIndex + 1) % enabledItems.length];
      next?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev =
        enabledItems[
          (currentIndex - 1 + enabledItems.length) % enabledItems.length
        ];
      prev?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      enabledItems[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      enabledItems[enabledItems.length - 1]?.focus();
    }
  };

  return (
    <div className={cn("relative inline-block", className)}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? closeMenu(false) : setOpen(true))}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-[6px] border border-hm-border bg-hm-surface text-left text-hm-ink transition-colors hover:border-hm-border-strong hover:bg-hm-subtle cursor-pointer min-w-0",
          size === "sm" ? "h-8 px-2.5 text-[12.5px]" : "h-9 px-3 text-[13px]",
          open && "border-hm-accent bg-hm-subtle",
          triggerClassName
        )}
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            selectedOption?.mono && "font-mono text-[12px]"
          )}
        >
          {selectedOption?.label ?? placeholder}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-hm-ink-muted transition-transform duration-150",
            open && "rotate-180 text-hm-ink"
          )}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          popover="manual"
          onKeyDown={handleMenuKeyDown}
          style={{
            position: "fixed",
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            right: "auto",
            bottom: "auto",
            minWidth: `${coords.minWidth}px`,
            maxWidth: "min(300px, calc(100vw - 16px))",
            margin: 0,
          }}
          className="hm-menu-surface z-50 overflow-hidden rounded-[8px] border border-hm-border bg-hm-surface shadow-[0_14px_30px_-14px_rgba(23,22,20,0.18)]"
        >
          <ScrollArea className="w-full" viewportClassName="max-h-[252px]">
            <div className="flex flex-col gap-1 p-1.5">
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  closeMenu(true);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer",
                  isSelected
                    ? "bg-hm-accent-tint text-hm-accent font-medium"
                    : "text-hm-ink hover:bg-hm-subtle focus:bg-hm-subtle"
                )}
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  {isSelected && <Check className="h-3.5 w-3.5 text-hm-accent" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate",
                      opt.mono && "font-mono text-[12px]"
                    )}
                  >
                    {opt.label}
                  </span>
                  {opt.description && (
                    <span className="block truncate text-[11px] text-hm-ink-muted">
                      {opt.description}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  );
}
