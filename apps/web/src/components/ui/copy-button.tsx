import { Check, Copy, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

interface CopyButtonProps {
  text: string;
  label?: string;
  accessibleLabel?: string;
  className?: string;
}

export function CopyButton({ text, label = "Copy", accessibleLabel, className }: CopyButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const [pending, setPending] = useState(false);
  const reset = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reset.current), []);

  const copy = async () => {
    window.clearTimeout(reset.current);
    setPending(true);
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
      reset.current = window.setTimeout(() => setStatus("idle"), 1800);
    } catch {
      setStatus("error");
    } finally {
      setPending(false);
    }
  };

  const Icon = status === "copied" ? Check : status === "error" ? TriangleAlert : Copy;

  return (
    <>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={accessibleLabel}
        disabled={pending}
        title={status === "error" ? "Select and copy the command manually, or retry." : undefined}
        className={cn("inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium text-hm-ink-muted hover:bg-hm-subtle hover:text-hm-ink disabled:cursor-wait", className)}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {status === "copied" ? "Copied" : status === "error" ? "Retry copy" : label}
      </button>
      <span role="status" className="sr-only">
        {status === "copied" ? "Copied to clipboard." : status === "error" ? "Copy failed. Select the text to copy it manually, or retry." : ""}
      </span>
    </>
  );
}
