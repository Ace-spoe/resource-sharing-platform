import type {
  AvatarBackdrop,
  AvatarCloakColor,
  AvatarConfig,
  AvatarEyes,
  AvatarHeadwear,
  AvatarProp,
  BadgeId,
} from "../types/api";
import { resolveAvatarConfig } from "../utils/archAvatar";

export type ArchAvatarSize = "sm" | "md" | "lg" | "xl";

export interface ArchAvatarProps {
  config?: Partial<AvatarConfig> | null;
  size?: ArchAvatarSize;
  alt?: string;
  className?: string;
}

const SIZE_CLASSES: Record<ArchAvatarSize, string> = {
  sm: "h-7 w-7 rounded-md",
  md: "h-9 w-9 rounded-lg",
  lg: "h-14 w-14 rounded-xl",
  xl: "h-24 w-24 rounded-2xl",
};

const BACKDROP_FILL: Record<AvatarBackdrop, string> = {
  paper: "#f8f9f8",
  stone: "#ebefec",
  teal_wash: "#e1efec",
  ochre_wash: "#f6ecd8",
  sage_grid: "#e6ece9",
  ink_slate: "#d6dedb",
};

const CLOAK_FILL: Record<AvatarCloakColor, { outer: string; inner: string }> = {
  teal: { outer: "#0f5c52", inner: "#0b463e" },
  slate: { outer: "#3e4e56", inner: "#2c3940" },
  ochre: { outer: "#855814", inner: "#64410d" },
  forest: { outer: "#1b4332", inner: "#122e22" },
  burgundy: { outer: "#6b2737", inner: "#4e1b27" },
  midnight: { outer: "#1e2a38", inner: "#121b25" },
};

const PIN_COLOR: Record<BadgeId, string> = {
  first_archive: "#0f5c52",
  verified_contributor: "#0f5c52",
  archive_pillar: "#855814",
  errata_spotter: "#6b2737",
  solution_sharer: "#855814",
  request_fulfiller: "#1b4332",
  trusted_helper: "#1e2a38",
  course_steward: "#0f5c52",
};

function renderEyes(eyes: AvatarEyes) {
  switch (eyes) {
    case "dots":
      return (
        <>
          <circle cx="27" cy="31" r="2.2" fill="#182026" />
          <circle cx="37" cy="31" r="2.2" fill="#182026" />
        </>
      );
    case "arch":
      return (
        <>
          <path
            d="M24 31.5C25 29.2 28.5 29.2 29.5 31.5"
            stroke="#182026"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M34.5 31.5C35.5 29.2 39 29.2 40 31.5"
            stroke="#182026"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );
    case "glasses":
      return (
        <>
          <circle cx="26.5" cy="31" r="4.2" fill="none" stroke="#182026" strokeWidth="1.75" />
          <circle cx="37.5" cy="31" r="4.2" fill="none" stroke="#182026" strokeWidth="1.75" />
          <path d="M30.7 31H33.3" stroke="#182026" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="26.5" cy="31" r="1.4" fill="#182026" />
          <circle cx="37.5" cy="31" r="1.4" fill="#182026" />
        </>
      );
    case "focused":
      return (
        <>
          <rect x="24" y="29.75" width="5.5" height="2.6" rx="1.3" fill="#182026" />
          <rect x="34.5" y="29.75" width="5.5" height="2.6" rx="1.3" fill="#182026" />
          <path d="M23.5 27.5L29.5 28.5" stroke="#182026" strokeWidth="1.25" strokeLinecap="round" />
          <path d="M40.5 27.5L34.5 28.5" stroke="#182026" strokeWidth="1.25" strokeLinecap="round" />
        </>
      );
    case "calm":
    default:
      return (
        <>
          <rect x="25.5" y="29.5" width="3" height="4.2" rx="1.5" fill="#182026" />
          <rect x="35.5" y="29.5" width="3" height="4.2" rx="1.5" fill="#182026" />
        </>
      );
  }
}

function renderHeadwear(headwear: AvatarHeadwear) {
  switch (headwear) {
    case "cap":
      return (
        <g>
          <path d="M18 22C18 14.5 24 10 32 10C40 10 46 14.5 46 22Z" fill="#182026" />
          <rect x="16" y="20" width="34" height="3.2" rx="1.6" fill="#0f5c52" />
        </g>
      );
    case "bookmark_band":
      return (
        <g>
          <rect x="16" y="20" width="32" height="4" rx="1" fill="#855814" />
          <path d="M43 20H47V31L45 28.5L43 31V20Z" fill="#855814" />
        </g>
      );
    case "mortarboard":
      return (
        <g>
          <polygon points="32,6 52,14 32,20 12,14" fill="#182026" />
          <rect x="22" y="16" width="20" height="5" rx="1" fill="#2c3940" />
          <path d="M49 15V25" stroke="#855814" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="49" cy="26" r="1.8" fill="#855814" />
        </g>
      );
    case "quill_beret":
      return (
        <g>
          <ellipse cx="31" cy="16" rx="15" ry="6.5" fill="#0b463e" />
          <path d="M41 13L50 6L46 14Z" fill="#ffffff" stroke="#182026" strokeWidth="1.1" strokeLinejoin="round" />
        </g>
      );
    case "laurel_clip":
      return (
        <g>
          <path d="M20 20C21.5 14 26 11 32 11C38 11 42.5 14 44 20" stroke="#855814" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <circle cx="32" cy="11" r="2.6" fill="#855814" />
        </g>
      );
    case "none":
    default:
      return null;
  }
}

function renderProp(prop: AvatarProp) {
  switch (prop) {
    case "sheet":
      return (
        <g transform="translate(44 35)">
          <rect width="12" height="15" rx="1.5" fill="#ffffff" stroke="#182026" strokeWidth="1.4" />
          <path d="M2.5 4.5H9.5M2.5 8H9.5M2.5 11.5H7" stroke="#0f5c52" strokeWidth="1.3" strokeLinecap="round" />
        </g>
      );
    case "pencil":
      return (
        <g transform="translate(46 31) rotate(18)">
          <rect x="0" y="0" width="4" height="16" rx="1" fill="#855814" stroke="#182026" strokeWidth="1.1" />
          <polygon points="0,16 4,16 2,20" fill="#f6ecd8" stroke="#182026" strokeWidth="1" />
        </g>
      );
    case "open_book":
      return (
        <g transform="translate(41 39)">
          <path d="M0 3C3 1 6 1 8 3C10 1 13 1 16 3V12C13 10.5 10 10.5 8 12C6 10.5 3 10.5 0 12V3Z" fill="#ffffff" stroke="#182026" strokeWidth="1.35" strokeLinejoin="round" />
          <path d="M8 3V12" stroke="#0f5c52" strokeWidth="1.2" />
        </g>
      );
    case "lantern":
      return (
        <g transform="translate(46 35)">
          <rect x="2" y="2" width="8" height="11" rx="2" fill="#fbf5e8" stroke="#855814" strokeWidth="1.4" />
          <path d="M4 2V0H8V2" stroke="#182026" strokeWidth="1.3" />
          <circle cx="6" cy="7.5" r="2.2" fill="#855814" />
        </g>
      );
    case "stamp":
      return (
        <g transform="translate(45 38)">
          <rect x="1" y="7" width="11" height="4" rx="1" fill="#6b2737" stroke="#182026" strokeWidth="1.2" />
          <path d="M4 7V3.5C4 2 5 1 6.5 1C8 1 9 2 9 3.5V7" fill="#855814" stroke="#182026" strokeWidth="1.2" />
        </g>
      );
    case "key":
      return (
        <g transform="translate(45 35)">
          <circle cx="5" cy="4.5" r="3.5" fill="none" stroke="#855814" strokeWidth="1.75" />
          <path d="M5 8V16M5 13H8.5M5 15.5H7.5" stroke="#855814" strokeWidth="1.75" strokeLinecap="round" />
        </g>
      );
    case "none":
    default:
      return null;
  }
}

/**
 * Modular inline-SVG mascot derived directly from CampArc's BrandMark paper-arch silhouette.
 * Zero external image requests; flat archival palette only.
 */
export function ArchAvatar({
  config,
  size = "md",
  alt,
  className = "",
}: ArchAvatarProps) {
  const resolved = resolveAvatarConfig(config);
  const cloak = CLOAK_FILL[resolved.cloakColor];
  const backdrop = BACKDROP_FILL[resolved.backdrop];

  return (
    <span
      className={[
        "inline-flex shrink-0 items-center justify-center overflow-hidden border border-border",
        SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ backgroundColor: backdrop }}
      role={alt ? "img" : undefined}
      aria-label={alt}
      aria-hidden={alt ? undefined : true}
    >
      <svg
        viewBox="0 0 64 64"
        className="h-full w-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {resolved.backdrop === "sage_grid" && (
          <g stroke="#c2cbc7" strokeWidth="0.75" opacity="0.65">
            <path d="M0 16H64M0 32H64M0 48H64M16 0V64M32 0V64M48 0V64" />
          </g>
        )}

        {/* Arch cloak body derived from BrandMark outer sheet */}
        <path
          d="M15 53V29C15 20.163 22.163 13 31 13H33C41.837 13 49 20.163 49 29V53H15Z"
          fill={cloak.outer}
        />
        {/* Inner paper face arch matching BrandMark cutout */}
        <path
          d="M21 53V31C21 24.925 25.925 20 32 20C38.075 20 43 24.925 43 31V53H21Z"
          fill="#ffffff"
        />
        {/* Subtle inner arch collar echoing BrandMark inner stroke */}
        <path
          d="M21 43C24 41.2 27.8 40.5 32 40.5C36.2 40.5 40 41.2 43 43V53H21V43Z"
          fill={cloak.inner}
        />
        <path
          d="M26 53V45C26 42.79 28.69 41 32 41C35.31 41 38 42.79 38 45V53"
          fill="#ebf4f2"
          opacity="0.22"
        />

        {/* Eyes */}
        {renderEyes(resolved.eyes)}

        {/* Headwear */}
        {renderHeadwear(resolved.headwear)}

        {/* Prop */}
        {renderProp(resolved.prop)}

        {/* Earned badge pin on cloak */}
        {resolved.pin !== "none" && (
          <g transform="translate(18 44)">
            <circle cx="0" cy="0" r="4.2" fill="#ffffff" stroke="#182026" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="2.2" fill={PIN_COLOR[resolved.pin]} />
          </g>
        )}

        {/* Keystone floor rule directly echoing BrandMark baseline */}
        <path
          d="M9 54.5H55"
          stroke="#182026"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

export default ArchAvatar;
