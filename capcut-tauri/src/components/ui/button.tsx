import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-xs font-semibold transition-[transform,background-color,border-color,color,opacity,box-shadow] duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-capcut-cyan/80 focus-visible:ring-offset-1 focus-visible:ring-offset-capcut-bg0 disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none",
  {
    variants: {
      variant: {
        default:
          "bg-capcut-cyan text-[#041016] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_1px_12px_rgba(0,212,255,0.22)] hover:brightness-105",
        emerald:
          "bg-emerald-400 text-[#03140e] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_1px_12px_rgba(52,211,153,0.22)] hover:bg-emerald-300",
        secondary:
          "bg-capcut-bg2 border border-border text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-white/20 hover:bg-capcut-bg3",
        ghost: "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground",
        outline:
          "border border-capcut-cyan/55 bg-capcut-cyan/[0.08] text-capcut-cyan hover:border-capcut-cyan hover:bg-capcut-cyan/[0.14]",
        destructive:
          "bg-destructive/15 border border-destructive/50 text-red-300 hover:bg-destructive/25",
      },
      size: {
        default: "h-8 px-3 py-1.5",
        sm: "h-7 px-2.5 text-[11px]",
        xs: "h-6 px-2 text-[10.5px]",
        icon: "h-7 w-7 shrink-0",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
