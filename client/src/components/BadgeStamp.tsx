import {
  BookmarkCheck,
  CheckCircle2,
  FileText,
  KeyRound,
  Landmark,
  Lock,
  PackageCheck,
  SearchCheck,
  ShieldCheck,
} from "lucide-react";
import type { BadgeId, BadgeInfo } from "../types/api";

export interface BadgeStampProps {
  badge: BadgeInfo;
  compact?: boolean;
  className?: string;
}

const BADGE_ICON: Record<BadgeId, typeof FileText> = {
  first_archive: FileText,
  verified_contributor: ShieldCheck,
  archive_pillar: Landmark,
  errata_spotter: SearchCheck,
  solution_sharer: CheckCircle2,
  request_fulfiller: PackageCheck,
  trusted_helper: BookmarkCheck,
  course_steward: KeyRound,
};

/**
 * Editorial bookplate ink-stamp badge (flat hairline card, zero glows or gamified XP styling).
 */
export function BadgeStamp({
  badge,
  compact = false,
  className = "",
}: BadgeStampProps) {
  const Icon = BADGE_ICON[badge.id] ?? FileText;
  const isEarned = badge.earned;

  if (compact) {
    return (
      <span
        className={[
          "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium",
          isEarned
            ? "border-accent-border bg-accent-soft text-accent"
            : "border-border bg-subtle text-ink-muted",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        title={isEarned ? badge.description : `Locked: ${badge.criteria}`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
        <span>{badge.name}</span>
      </span>
    );
  }

  return (
    <div
      className={[
        "flex items-start gap-3 rounded-xl border p-3.5 transition-colors",
        isEarned
          ? "border-accent-border bg-surface"
          : "border-border border-dashed bg-subtle/60",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div
        className={[
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border",
          isEarned
            ? "border-accent-border bg-accent-soft text-accent"
            : "border-border bg-canvas text-ink-muted",
        ].join(" ")}
      >
        {isEarned ? (
          <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
        ) : (
          <Lock className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={[
              "text-sm font-medium",
              isEarned ? "text-ink" : "text-ink-secondary",
            ].join(" ")}
          >
            {badge.name}
          </span>
          {isEarned && badge.awardedAt && (
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {new Date(badge.awardedAt).toLocaleDateString(undefined, {
                month: "short",
                year: "numeric",
              })}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
          {isEarned ? badge.description : `How to unlock: ${badge.criteria}`}
        </p>
      </div>
    </div>
  );
}

export default BadgeStamp;
