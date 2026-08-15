import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/cn";
import { focusRing } from "../../lib/focus";

/**
 * Lumo Card.
 *
 * The default is a white surface with a hairline border, 12px radius, and no shadow —
 * separation in Lumo comes from borders first. `elevated` opts into the secondary
 * mechanism; `interactive` adds hover/focus affordances for cards that are themselves
 * a control.
 */
const cardVariants = cva("rounded-lg border bg-card text-card-foreground", {
  variants: {
    variant: {
      default: "border-border",
      bordered: "border-border-strong",
      elevated: "border-border shadow-md",
      interactive: cn(
        "border-border transition-colors duration-(--duration-fast) ease-out",
        "hover:border-border-strong hover:bg-accent/40",
        focusRing,
      ),
      kpi: "border-border",
      compact: "border-border",
    },
  },
  defaultVariants: { variant: "default" },
});

export interface CardProps extends React.ComponentProps<"div">, VariantProps<typeof cardVariants> {}

function Card({ className, variant, ...props }: CardProps) {
  return <div className={cn(cardVariants({ variant }), className)} {...props} />;
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      // Wraps rather than forcing a min-content width: a header with a long title and a
      // trailing action must not be what makes a card too wide for its column.
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 sm:px-5",
        className,
      )}
      {...props}
    />
  );
}

/** Renders an `<h3>` by default — override with `as` when the heading level differs. */
function CardTitle({
  className,
  as: Comp = "h3",
  ...props
}: React.ComponentProps<"h3"> & { as?: "h2" | "h3" | "h4" | "div" }) {
  return <Comp className={cn("text-lg font-semibold leading-none", className)} {...props} />;
}

function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("text-muted-foreground text-base", className)} {...props} />;
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("px-4 pb-4 sm:px-5 sm:pb-5", className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("border-border flex items-center gap-3 border-t px-4 py-3 sm:px-5", className)}
      {...props}
    />
  );
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter, cardVariants };
