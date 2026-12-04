import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium tracking-tight transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40 select-none cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground rounded-lg shadow-xs hover:brightness-105 active:translate-y-[0.5px]",
        destructive:
          "bg-destructive text-destructive-foreground rounded-lg shadow-xs hover:brightness-105 active:translate-y-[0.5px]",
        outline:
          "border border-border bg-card text-foreground rounded-lg shadow-xs hover:bg-accent hover:border-foreground/20 active:translate-y-[0.5px]",
        secondary:
          "bg-secondary text-secondary-foreground rounded-lg hover:bg-accent active:translate-y-[0.5px]",
        ghost:
          "text-muted-foreground hover:text-foreground hover:bg-accent rounded-lg",
        link:
          "text-primary underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        default: "h-10 px-5 py-2 text-sm",
        sm:      "h-8 px-3 py-1.5 text-xs rounded-md",
        lg:      "h-12 px-7 py-3 text-base",
        icon:    "h-9 w-9 rounded-lg",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

// eslint-disable-next-line react-refresh/only-export-components
export { Button, buttonVariants };

