import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors",
  {
    variants: {
      variant: {
        default: "border-capcut-cyan/40 bg-capcut-cyan/15 text-capcut-cyan",
        emerald: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
        amber: "border-amber-500/40 bg-amber-500/15 text-amber-300",
        destructive: "border-red-500/40 bg-red-500/15 text-red-300",
        violet: "border-violet-500/40 bg-violet-500/15 text-violet-300",
        muted: "border-border bg-capcut-bg3 text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
