import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11.5px] font-medium leading-tight",
  {
    variants: {
      tone: {
        neutral: "bg-hm-subtle text-hm-ink-muted border-hm-border",
        accent: "bg-hm-accent-tint text-hm-accent border-hm-accent-border",
        amber: "bg-hm-amber-tint text-hm-amber-ink border-hm-amber-border",
        crimson: "bg-hm-crimson-tint text-hm-crimson-ink border-hm-crimson-border",
        cobalt: "bg-hm-cobalt-tint text-hm-cobalt-ink border-hm-cobalt-border",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  }
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
