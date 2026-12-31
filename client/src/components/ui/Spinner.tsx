import { Loader2 } from "lucide-react";

export interface SpinnerProps {
  label?: string;
  size?: "sm" | "md";
  className?: string;
}

export function Spinner({
  label = "Loading",
  size = "md",
  className = "",
}: SpinnerProps) {
  const sizeClass = size === "sm" ? "h-4 w-4" : "h-5 w-5";

  return (
    <span
      role="status"
      aria-live="polite"
      className={["inline-flex items-center gap-2 text-sm text-ink-secondary", className]
        .filter(Boolean)
        .join(" ")}
    >
      <Loader2
        className={`${sizeClass} animate-spin shrink-0 text-accent`}
        strokeWidth={1.6}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}

export interface SkeletonProps {
  className?: string;
}

/**
 * Static subtle surface block for loading states (no decorative pulsing).
 */
export function Skeleton({ className = "h-4 w-full" }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={[
        "rounded-md bg-subtle border border-border/60",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}
