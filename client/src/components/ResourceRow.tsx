import { Download, MessageSquare, Star, User } from "lucide-react";
import { Link } from "react-router-dom";
import { getApiBaseUrl } from "../api/client";
import type { StudyResource } from "../types/api";
import {
  formatExamType,
  formatFileSize,
  formatResourceType,
  formatSemester,
} from "../utils/archive";
import { ArchAvatar } from "./ArchAvatar";
import { CodePill, Tag, VerificationBadge } from "./ui";

export type StudyResourceLike = StudyResource;

export interface ResourceRowProps {
  resource: StudyResourceLike;
  showCourse?: boolean;
  className?: string;
}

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
  const ratingCount =
    typeof resource.ratingCount === "number" ? resource.ratingCount : 0;
  const averageRating = getAverageRating(resource);
  const hasRatings = ratingCount > 0 && averageRating !== null;
  const commentCount =
    typeof resource.commentCount === "number" ? resource.commentCount : 0;
  const uploader = resource.uploader ?? resource.uploadedBy ?? null;

  const formattedSize = formatFileSize(resource.fileSize);
  const downloadUrl = `${getApiBaseUrl()}/api/resources/${encodeURIComponent(resource.id)}/download`;
  const resourceTypeLabel = formatResourceType(resource.resourceType);

  const metadataParts: string[] = [];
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
        "flex flex-col gap-3 px-4 py-3 transition-colors duration-150 hover:bg-subtle/50 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-4",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {hasRatings ? (
          <div
            className="flex w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-canvas py-1.5 text-center sm:w-14"
            aria-label={`Resource rating ${averageRating.toFixed(1)} out of 5 from ${ratingCount} ${ratingCount === 1 ? "rating" : "ratings"}`}
          >
            <div className="inline-flex items-center gap-0.5">
              <Star
                className="h-3 w-3 shrink-0 fill-accent text-accent"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span className="font-mono text-xs font-semibold leading-none text-ink tabular-nums">
                {averageRating.toFixed(1)}
              </span>
            </div>
            <span className="mt-1 font-mono text-xs leading-none text-ink-muted tabular-nums">
              ({ratingCount})
            </span>
          </div>
        ) : (
          <div className="flex w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-subtle/50 py-1.5 text-center sm:w-14">
            <span
              className="font-mono text-xs leading-none text-ink-muted"
              aria-hidden="true"
            >
              —
            </span>
            <span className="sr-only">No ratings</span>
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {showCourse && resource.course?.code ? (
              <CodePill>{resource.course.code}</CodePill>
            ) : null}
            <Tag>{resourceTypeLabel}</Tag>
            <VerificationBadge status={resource.verificationStatus} />
          </div>

          <Link
            to={`/resources/${resource.id}`}
            className="block min-w-0 text-base font-medium leading-snug text-ink transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {resource.title}
          </Link>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
            {metadataParts.map((part, index) => {
              const isMonoPart = Boolean(
                resource.academicYear && part === resource.academicYear
              );
              return (
                <span
                  key={`${part}-${index}`}
                  className="inline-flex items-center gap-2"
                >
                  {index > 0 ? (
                    <span className="text-border-strong" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  <span
                    className={isMonoPart ? "font-mono tabular-nums" : undefined}
                  >
                    {part}
                  </span>
                </span>
              );
            })}

            {formattedSize ? (
              <span className="inline-flex items-center gap-2">
                {metadataParts.length > 0 ? (
                  <span className="text-border-strong" aria-hidden="true">
                    /
                  </span>
                ) : null}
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

            {uploader && uploader.id && uploader.name ? (
              <Link
                to={`/profile/${uploader.id}`}
                className="inline-flex items-center gap-1.5 rounded-md py-0.5 text-ink-secondary transition-colors hover:text-accent"
              >
                <ArchAvatar
                  config={uploader.avatarConfig}
                  size="sm"
                  className="h-4 w-4 rounded-sm border-border"
                />
                <span className="max-w-28 truncate">{uploader.name}</span>
              </Link>
            ) : null}

            <Link
              to={`/resources/${resource.id}#discussion`}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-xs text-ink-muted transition-colors hover:bg-subtle hover:text-accent tabular-nums"
              aria-label={`${commentCount} ${commentCount === 1 ? "comment" : "comments"} on ${resource.title}`}
            >
              <MessageSquare
                className="h-3 w-3 shrink-0"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>{commentCount}</span>
            </Link>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center pl-15 sm:pl-0">
        <a
          href={downloadUrl}
          aria-label={`Download ${resource.title}`}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink transition-colors duration-150 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
        >
          <Download
            className="h-4 w-4 shrink-0 text-ink-secondary"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span>Download</span>
        </a>
      </div>
    </article>
  );
}

export default ResourceRow;
