import { CheckCircle2, Clock3, ShieldOff } from "lucide-react";
import type { ReactNode } from "react";
import type { VerificationStatus } from "../../types/api";

export interface VerificationBadgeProps {
  status: VerificationStatus;
  className?: string;
}

const STATUS_META: Record<
  VerificationStatus,
  { label: string; classes: string; icon: typeof CheckCircle2 }
> = {
  verified: {
    label: "Verified",
    classes: "bg-verified-soft text-verified border-verified-border",
    icon: CheckCircle2,
  },
  unverified: {
    label: "Unverified",
    classes: "bg-unverified-soft text-unverified border-unverified-border",
    icon: Clock3,
  },
  taken_down: {
    label: "Taken down",
    classes: "bg-danger-soft text-danger border-danger-border",
    icon: ShieldOff,
  },
};

export function VerificationBadge({
  status,
  className = "",
}: VerificationBadgeProps) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;

  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
        meta.classes,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export interface TagProps {
  children: ReactNode;
  className?: string;
}

export function Tag({ children, className = "" }: TagProps) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-md border border-border bg-subtle px-2 py-0.5 text-xs font-medium text-ink-secondary",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}

export interface CodePillProps {
  children: ReactNode;
  className?: string;
}

/**
 * Monospace archival identifier for course codes (CSC101), academic years (2024/25),
 * and numeric reference codes.
 */
export function CodePill({ children, className = "" }: CodePillProps) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-md border border-border bg-subtle px-2 py-0.5 font-mono text-xs font-medium text-ink tabular-nums",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}
