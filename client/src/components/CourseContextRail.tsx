import { FilePlus2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import type { ApiEnvelope, CourseContributor } from "../types/api";
import { ArchAvatar } from "./ArchAvatar";
import { Button } from "./ui";

export interface CourseContextRailProps {
  courseId: string;
  courseCode: string;
  totalResources: number;
  missingExamsCount: number;
  onRequestExam: () => void;
}

/**
 * Quiet xl+ desktop side rail echoing Reddit's course context column inside CampArc's archival palette.
 * Lists top contributors strictly by Verified Study Resource count (zero karma leaderboard).
 */
export function CourseContextRail({
  courseId,
  courseCode,
  totalResources,
  missingExamsCount,
  onRequestExam,
}: CourseContextRailProps) {
  const [contributors, setContributors] = useState<CourseContributor[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function loadContributors() {
      try {
        const res = await apiClient<ApiEnvelope<CourseContributor[]>>(
          `/courses/${encodeURIComponent(courseId)}/contributors`,
          { suppressSlowBanner: true }
        );
        if (!cancelled && Array.isArray(res?.data)) {
          setContributors(res.data);
        }
      } catch {
        // Optional rail metadata should never block the course archive.
      }
    }
    void loadContributors();
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  return (
    <aside
      aria-label={`${courseCode} archive context`}
      className="hidden w-[280px] shrink-0 space-y-4 xl:block"
    >
      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="keystone-rule pb-2.5">
          <h2 className="font-sans text-sm font-semibold text-ink">
            Archive summary
          </h2>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <dt className="text-xs text-ink-muted">Study Resources</dt>
            <dd className="mt-0.5 font-mono text-lg font-medium text-ink tabular-nums">
              {totalResources}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Missing exams</dt>
            <dd className="mt-0.5 font-mono text-lg font-medium text-ink tabular-nums">
              {missingExamsCount}
            </dd>
          </div>
        </dl>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onRequestExam}
          className="mt-4 w-full"
        >
          <FilePlus2 className="h-4 w-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
          <span>Request this exam</span>
        </Button>
      </div>

      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="flex items-center justify-between border-b border-border pb-2.5">
          <h2 className="font-sans text-sm font-semibold text-ink">
            Key contributors
          </h2>
          <span className="text-xs text-ink-muted">By verified</span>
        </div>

        {contributors.length === 0 ? (
          <p className="mt-3 text-xs leading-relaxed text-ink-muted">
            Verified uploaders for this Course will appear here as papers are reviewed.
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {contributors.map((item) => (
              <li key={item.user.id}>
                <Link
                  to={`/profile/${item.user.id}`}
                  className="flex items-center justify-between gap-2.5 rounded-lg p-1 -mx-1 transition-colors hover:bg-subtle"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ArchAvatar config={item.user.avatarConfig} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {item.user.name}
                      </p>
                      {item.user.displayTag ? (
                        <p className="truncate text-xs text-ink-muted">
                          {item.user.displayTag}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <span
                    className="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-accent tabular-nums"
                    title={`${item.verifiedUploads} Verified Study Resources`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                    {item.verifiedUploads}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

export default CourseContextRail;
