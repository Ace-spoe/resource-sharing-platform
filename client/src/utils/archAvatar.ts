import type { AvatarConfig, BadgeId } from "../types/api";

export type AvatarSlotKey = keyof AvatarConfig;

export interface AvatarOption<T extends string = string> {
  id: T;
  label: string;
  requiredBadge: BadgeId | null;
  swatch?: string;
}

export const BADGE_LABELS: Record<BadgeId, string> = {
  first_archive: "First Sheet",
  verified_contributor: "Verified Archivist",
  archive_pillar: "Keystone Contributor",
  errata_spotter: "Errata Spotter",
  solution_sharer: "Solution Sharer",
  request_fulfiller: "Gap Filler",
  trusted_helper: "Reading Room Helper",
  course_steward: "Course Steward",
};

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  backdrop: "paper",
  cloakColor: "teal",
  eyes: "calm",
  headwear: "none",
  prop: "none",
  pin: "none",
};

export const AVATAR_SLOT_LABELS: Record<AvatarSlotKey, string> = {
  backdrop: "Backdrop",
  cloakColor: "Arch cloak",
  eyes: "Expression",
  headwear: "Headwear",
  prop: "Carry prop",
  pin: "Badge pin",
};

export const AVATAR_CATALOG: Record<AvatarSlotKey, readonly AvatarOption[]> = {
  backdrop: [
    { id: "paper", label: "Paper", requiredBadge: null, swatch: "#f8f9f8" },
    { id: "stone", label: "Stone", requiredBadge: null, swatch: "#ebefec" },
    {
      id: "teal_wash",
      label: "Teal wash",
      requiredBadge: "first_archive",
      swatch: "#e1efec",
    },
    {
      id: "ochre_wash",
      label: "Ochre wash",
      requiredBadge: "solution_sharer",
      swatch: "#f6ecd8",
    },
    {
      id: "sage_grid",
      label: "Ledger grid",
      requiredBadge: "archive_pillar",
      swatch: "#e6ece9",
    },
    {
      id: "ink_slate",
      label: "Reading slate",
      requiredBadge: "course_steward",
      swatch: "#d6dedb",
    },
  ],
  cloakColor: [
    { id: "teal", label: "Teal", requiredBadge: null, swatch: "#0f5c52" },
    { id: "slate", label: "Slate", requiredBadge: null, swatch: "#3e4e56" },
    { id: "ochre", label: "Ochre", requiredBadge: null, swatch: "#855814" },
    {
      id: "forest",
      label: "Deep forest",
      requiredBadge: "verified_contributor",
      swatch: "#1b4332",
    },
    {
      id: "burgundy",
      label: "Oxblood",
      requiredBadge: "errata_spotter",
      swatch: "#6b2737",
    },
    {
      id: "midnight",
      label: "Archival ink",
      requiredBadge: "trusted_helper",
      swatch: "#1e2a38",
    },
  ],
  eyes: [
    { id: "calm", label: "Calm", requiredBadge: null },
    { id: "dots", label: "Dots", requiredBadge: null },
    { id: "arch", label: "Arch", requiredBadge: null },
    {
      id: "glasses",
      label: "Reading specs",
      requiredBadge: "verified_contributor",
    },
    { id: "focused", label: "Focused", requiredBadge: "request_fulfiller" },
  ],
  headwear: [
    { id: "none", label: "None", requiredBadge: null },
    { id: "cap", label: "Study cap", requiredBadge: "first_archive" },
    {
      id: "bookmark_band",
      label: "Ribbon band",
      requiredBadge: "errata_spotter",
    },
    {
      id: "mortarboard",
      label: "Mortarboard",
      requiredBadge: "archive_pillar",
    },
    {
      id: "quill_beret",
      label: "Quill beret",
      requiredBadge: "solution_sharer",
    },
    {
      id: "laurel_clip",
      label: "Steward clip",
      requiredBadge: "course_steward",
    },
  ],
  prop: [
    { id: "none", label: "None", requiredBadge: null },
    { id: "sheet", label: "Exam sheet", requiredBadge: "first_archive" },
    { id: "pencil", label: "Draft pencil", requiredBadge: "errata_spotter" },
    {
      id: "open_book",
      label: "Open volume",
      requiredBadge: "solution_sharer",
    },
    { id: "lantern", label: "Desk lamp", requiredBadge: "request_fulfiller" },
    { id: "stamp", label: "Ink stamp", requiredBadge: "trusted_helper" },
    { id: "key", label: "Archive key", requiredBadge: "course_steward" },
  ],
  pin: [
    { id: "none", label: "None", requiredBadge: null },
    {
      id: "first_archive",
      label: "First Sheet",
      requiredBadge: "first_archive",
    },
    {
      id: "verified_contributor",
      label: "Verified",
      requiredBadge: "verified_contributor",
    },
    {
      id: "archive_pillar",
      label: "Keystone",
      requiredBadge: "archive_pillar",
    },
    {
      id: "errata_spotter",
      label: "Errata",
      requiredBadge: "errata_spotter",
    },
    {
      id: "solution_sharer",
      label: "Solution",
      requiredBadge: "solution_sharer",
    },
    {
      id: "request_fulfiller",
      label: "Gap Filler",
      requiredBadge: "request_fulfiller",
    },
    {
      id: "trusted_helper",
      label: "Helper",
      requiredBadge: "trusted_helper",
    },
    {
      id: "course_steward",
      label: "Steward",
      requiredBadge: "course_steward",
    },
  ],
};

export function resolveAvatarConfig(
  raw?: Partial<AvatarConfig> | null
): AvatarConfig {
  return {
    backdrop: raw?.backdrop ?? DEFAULT_AVATAR_CONFIG.backdrop,
    cloakColor: raw?.cloakColor ?? DEFAULT_AVATAR_CONFIG.cloakColor,
    eyes: raw?.eyes ?? DEFAULT_AVATAR_CONFIG.eyes,
    headwear: raw?.headwear ?? DEFAULT_AVATAR_CONFIG.headwear,
    prop: raw?.prop ?? DEFAULT_AVATAR_CONFIG.prop,
    pin: raw?.pin ?? DEFAULT_AVATAR_CONFIG.pin,
  };
}
