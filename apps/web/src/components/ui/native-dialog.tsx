import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";
import { ScrollArea } from "@/components/ui/scroll-area";

export interface NativeDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
}

export function NativeDialog({
  open,
  onClose,
  title,
  children,
  footer,
  onSubmit,
}: NativeDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const closingProgrammaticallyRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      closingProgrammaticallyRef.current = false;
      dialog.showModal();
    } else if (!open && dialog.open) {
      closingProgrammaticallyRef.current = true;
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      if (closingProgrammaticallyRef.current) {
        closingProgrammaticallyRef.current = false;
        return;
      }
      onClose();
    };

    dialog.addEventListener("close", handleClose);

    // Progressive enhancement fallback for browsers without <dialog closedby="any">
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    const supportsClosedBy = "closedBy" in HTMLDialogElement.prototype;
    if (!supportsClosedBy) {
      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      if (!supportsClosedBy) {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      }
    };
  }, [onClose]);

  const sections = (
    <>
      {/* Pinned Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-hm-border bg-hm-surface px-5 py-3.5">
        <h1 id={titleId} className="text-[15px] font-semibold text-hm-ink">
          {title}
        </h1>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close dialog"
          className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body (only scrollable region in modal) */}
      <ScrollArea
        className="min-h-0 flex-1"
        viewportClassName="max-h-[calc(85dvh-8.5rem)]"
      >
        <div className="p-5">{children}</div>
      </ScrollArea>

      {/* Pinned Footer */}
      {footer && (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-hm-border bg-hm-subtle/45 px-5 py-3">
          {footer}
        </div>
      )}
    </>
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      {onSubmit ? (
        <form
          onSubmit={onSubmit}
          className="flex max-h-[min(85dvh,680px)] flex-col overflow-hidden"
        >
          {sections}
        </form>
      ) : (
        <div className="flex max-h-[min(85dvh,680px)] flex-col overflow-hidden">
          {sections}
        </div>
      )}
    </dialog>
  );
}
