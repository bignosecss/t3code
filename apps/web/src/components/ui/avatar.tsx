import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "~/lib/utils";

// bdesign names sm/md/lg; `compact` is the documented dense-list adaptation
// (20px) used where host rows were 16px.
// Host base look stays theme-native; the bdesign skin repaints the accent container.
// `--avatar-bg`/`--avatar-fg` let a host identity keep its own hue under official themes.
const avatarVariants = cva(
  "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--avatar-bg,var(--muted))] font-sans font-medium text-[var(--avatar-fg,var(--muted-foreground))]",
  {
    defaultVariants: { size: "md" },
    variants: {
      size: {
        compact: "size-5 text-[0.625rem] leading-none",
        // Host dense-row fill: the caller's wrapper owns the size.
        fill: "size-full text-[0.625rem] leading-none",
        sm: "size-8 text-xs",
        md: "size-10 text-sm",
        lg: "size-12 text-base",
      },
    },
  },
);

interface AvatarProps extends React.ComponentProps<"span">, VariantProps<typeof avatarVariants> {
  /** Image URL; initials render when absent or after a load error. */
  src?: string | null | undefined;
  /** Accessible name for the person or entity. Required. */
  alt: string;
  /** One or two characters shown without an image. */
  fallback: string;
  onImageError?: (() => void) | undefined;
}

function Avatar({ src, alt, fallback, size, className, onImageError, ref, ...props }: AvatarProps) {
  const initials = [...fallback].slice(0, 2).join("");
  return (
    <span
      ref={ref}
      className={cn(avatarVariants({ size }), className)}
      data-size={size ?? "md"}
      data-slot="avatar"
      {...props}
    >
      {src ? (
        <img
          alt={alt}
          className="size-full object-cover"
          loading="lazy"
          onError={onImageError}
          src={src}
        />
      ) : (
        <span aria-label={alt} data-slot="avatar-fallback" role="img">
          {initials}
        </span>
      )}
    </span>
  );
}

export { Avatar, type AvatarProps };
