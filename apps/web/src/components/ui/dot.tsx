import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "~/lib/utils";

const dotVariants = cva("inline-block shrink-0 rounded-full", {
  defaultVariants: { ring: "none", size: "md", tone: "neutral" },
  variants: {
    ring: {
      none: "",
      surface: "ring-2 ring-sidebar",
    },
    size: {
      sm: "size-1.5",
      md: "size-2",
    },
    tone: {
      neutral: "bg-muted-foreground/55",
      accent: "bg-primary",
      success: "bg-success",
      warning: "bg-warning",
      info: "bg-info",
      error: "bg-destructive",
    },
  },
});

interface DotProps extends React.ComponentProps<"span">, VariantProps<typeof dotVariants> {
  /** When provided, the dot becomes an image with this accessible name. */
  label?: string | undefined;
}

/** A tiny status dot. Decorative unless `label` explains the color. */
function Dot({ tone, size, ring, label, className, ref, ...props }: DotProps) {
  return (
    <span
      ref={ref}
      {...(label === undefined ? { "aria-hidden": true } : { "aria-label": label, role: "img" })}
      className={cn(dotVariants({ ring, size, tone }), className)}
      data-size={size ?? "md"}
      data-slot="dot"
      data-tone={tone ?? "neutral"}
      {...props}
    />
  );
}

export { Dot, type DotProps };
