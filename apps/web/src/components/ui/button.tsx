import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-[6px] font-medium transition-[background-color,border-color,color,transform] duration-150 cursor-pointer disabled:opacity-50 disabled:pointer-events-none active:translate-y-px",
  {
    variants: {
      variant: {
        primary:
          "bg-hm-accent text-white hover:bg-hm-accent-hover border border-transparent",
        secondary:
          "bg-hm-subtle text-hm-ink hover:bg-hm-subtle-hover border border-hm-border",
        outline:
          "bg-hm-surface text-hm-ink hover:bg-hm-subtle border border-hm-border hover:border-hm-border-strong",
        ghost:
          "bg-transparent text-hm-ink-muted hover:text-hm-ink hover:bg-hm-subtle border border-transparent",
        destructive:
          "bg-hm-crimson text-white hover:bg-hm-crimson-hover border border-transparent",
      },
      size: {
        sm: "h-8 px-2.5 text-[13px]",
        md: "h-9 px-3.5 text-[13px]",
        lg: "h-11 px-5 text-[14px]",
        icon: "h-8 w-8 p-0",
      },
    },
    defaultVariants: {
      variant: "outline",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
