import {
  BookOpen,
  Download,
  File,
  FileText,
  Presentation,
  Star,
  User,
} from "lucide-react";
import { Link } from "react-router-dom";
import { getApiBaseUrl } from "../api/client";
import type { ResourceType, StudyResource } from "../types/api";
import {
  formatExamType,
  formatFileSize,
  formatResourceType,
  formatSemester,
} from "../utils/archive";
import { CodePill, VerificationBadge } from "./ui";

export type StudyResourceLike = StudyResource;

export interface ResourceRowProps {
  resource: StudyResourceLike;
  showCourse?: boolean;
  className?: string;
}

const TYPE_ICONS: Record<ResourceType, typeof FileText> = {
  past_exam: FileText,
  notes: BookOpen,
  slides: Presentation,
  other: File,
};

function parseNumericRating(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function getAverageRating(resource: StudyResourceLike): number | null {
  return (
    parseNumericRating(resource.avgRating) ??
    parseNumericRating(resource.averageRating)
  );
}

export function ResourceRow({
  resource,
  showCourse = true,
  className = "",
}: ResourceRowProps) {
  const Icon = TYPE_ICONS[resource.resourceType] ?? File;
  const ratingCount =
    typeof resource.ratingCount === "number" ? resource.ratingCount : 0;
  const averageRating = getAverageRating(resource);
  const hasRatings = ratingCount > 0 && averageRating !== null;

  const formattedSize = formatFileSize(resource.fileSize);
  const downloadUrl = `${getApiBaseUrl()}/api/resources/${encodeURIComponent(resource.id)}/download`;

  const metadataParts: string[] = [formatResourceType(resource.resourceType)];
  if (resource.academicYear) {
    metadataParts.push(resource.academicYear);
  }
  if (resource.semester) {
    metadataParts.push(formatSemester(resource.semester));
  }
  if (resource.examType) {
    metadataParts.push(formatExamType(resource.examType));
  }

  return (
    <article
      className={[
        "flex flex-col gap-3 px-4 py-4 transition-colors duration-150 hover:bg-subtle/50 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:px-5",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-subtle text-ink-secondary"
          aria-hidden="true"
        >
          <Icon className="h-4 w-4" strokeWidth={1.6} />
        </span>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <Link
              to={`/resources/${resource.id}`}
              className="min-w-0 font-medium leading-snug text-ink transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {resource.title}
            </Link>
            <VerificationBadge status={resource.verificationStatus} />
            {showCourse && resource.course?.code ? (
              <CodePill>{resource.course.code}</CodePill>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
            {metadataParts.map((part, index) => {
              const isMonoPart = Boolean(
                resource.academicYear && part === resource.academicYear
              );
              return (
                <span key={`${part}-${index}`} className="inline-flex items-center gap-2">
                  {index > 0 ? (
                    <span className="text-border-strong" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  <span className={isMonoPart ? "font-mono tabular-nums" : undefined}>
                    {part}
                  </span>
                </span>
              );
            })}

            {formattedSize ? (
              <span className="inline-flex items-center gap-2">
                <span className="text-border-strong" aria-hidden="true">
                  /
                </span>
                <span className="font-mono tabular-nums">{formattedSize}</span>
              </span>
            ) : null}

            {resource.teacherName ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-1.5 py-0.5 text-ink-secondary">
                <User
                  className="h-3 w-3 shrink-0 text-ink-muted"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span>{resource.teacherName}</span>
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 pl-11 sm:justify-end sm:gap-4 sm:pl-0">
        {hasRatings ? (
          <div
            className="inline-flex items-center gap-1 text-xs text-ink-secondary"
            aria-label={`Resource rating ${averageRating.toFixed(1)} out of 5 from ${ratingCount} ${ratingCount === 1 ? "rating" : "ratings"}`}
          >
            <Star
              className="h-3.5 w-3.5 shrink-0 fill-accent text-accent"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span className="font-mono font-medium text-ink tabular-nums">
              {averageRating.toFixed(1)}
            </span>
            <span className="font-mono text-ink-muted tabular-nums">
              ({ratingCount})
            </span>
          </div>
        ) : (
          <span className="text-xs text-ink-muted">No ratings</span>
        )}

        <a
          href={downloadUrl}
          aria-label={`Download ${resource.title}`}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink transition-colors duration-150 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
        >
          <Download className="h-4 w-4 shrink-0 text-ink-secondary" strokeWidth={1.6} aria-hidden="true" />
          <span>Download</span>
        </a>
      </div>
    </article>
  );
}

export default ResourceRow;
