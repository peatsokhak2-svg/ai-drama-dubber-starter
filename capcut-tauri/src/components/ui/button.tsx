import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-capcut-cyan text-[#061018] shadow-[0_0_14px_rgba(0,212,255,0.28)] hover:brightness-110 font-bold",
        emerald: "bg-gradient-to-r from-emerald-500 to-cyan-400 text-[#051314] font-bold hover:brightness-110",
        secondary: "bg-capcut-bg2 border border-border text-foreground hover:border-capcut-cyan/70 hover:text-capcut-cyan",
        ghost: "text-muted-foreground hover:bg-capcut-bg3 hover:text-foreground",
        outline: "border border-border bg-transparent text-foreground hover:border-capcut-cyan hover:text-capcut-cyan",
        destructive: "bg-destructive/15 border border-destructive/60 text-red-300 hover:bg-destructive/25",
      },
      size: {
        default: "h-8 px-3 py-1.5",
        sm: "h-7 px-2.5 text-[11px]",
        xs: "h-6 px-2 text-[10.5px]",
        icon: "h-7 w-7",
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
