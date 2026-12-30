import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Info,
} from "lucide-react";
import type { ReactNode } from "react";

export type BannerTone = "info" | "warning" | "error" | "success";

export interface BannerProps {
  tone?: BannerTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  role?: "alert" | "status" | "note";
  className?: string;
}

const TONE_META: Record<
  BannerTone,
  { classes: string; icon: typeof Info; defaultRole: "alert" | "status" }
> = {
  info: {
    classes: "bg-subtle border-border-strong text-ink",
    icon: Info,
    defaultRole: "status",
  },
  warning: {
    classes: "bg-unverified-soft border-unverified-border text-unverified",
    icon: Clock3,
    defaultRole: "status",
  },
  error: {
    classes: "bg-danger-soft border-danger-border text-danger",
    icon: AlertCircle,
    defaultRole: "alert",
  },
  success: {
    classes: "bg-verified-soft border-verified-border text-verified",
    icon: CheckCircle2,
    defaultRole: "status",
  },
};

export function Banner({
  tone = "info",
  title,
  children,
  action,
  role,
  className = "",
}: BannerProps) {
  const meta = TONE_META[tone];
  const Icon = meta.icon;

  return (
    <div
      role={role ?? meta.defaultRole}
      className={[
        "flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between",
        meta.classes,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
        <div className="min-w-0 space-y-0.5 leading-relaxed">
          {title ? <p className="font-medium text-ink">{title}</p> : null}
          <div>{children}</div>
        </div>
      </div>
      {action ? <div className="shrink-0 sm:pl-3">{action}</div> : null}
    </div>
  );
}

export default Banner;
