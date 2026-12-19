import type { ComponentPropsWithoutRef } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/cn";

interface ScrollTextareaProps extends Omit<ComponentPropsWithoutRef<"textarea">, "defaultValue" | "value"> {
  value: string;
}

export function ScrollTextarea({ className, value, ...props }: ScrollTextareaProps) {
  const field = "col-start-1 row-start-1 min-w-0 px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]";

  return (
    <ScrollArea
      type="auto"
      className={cn("rounded-md border border-hm-border bg-hm-surface text-[13px] leading-5 text-hm-ink focus-within:border-hm-accent", className)}
      viewportClassName="max-h-40"
    >
      <div className="grid grid-cols-[minmax(0,1fr)] pr-2">
        {/* Match the textarea's wrapped height so the ScrollArea owns overflow. */}
        <div aria-hidden="true" className={cn(field, "invisible")}>{value}{" "}</div>
        <textarea
          {...props}
          value={value}
          className={cn(field, "w-full resize-none overflow-hidden bg-transparent focus:outline-none")}
        />
      </div>
    </ScrollArea>
  );
}
