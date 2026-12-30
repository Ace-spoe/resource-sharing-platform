import { Star, Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { ApiEnvelope } from "../types/api";
import { Banner, Button, Skeleton, TextAreaField } from "./ui";

interface RatingEntry {
  id: string;
  userId?: string;
  score: number;
  review?: string | null;
  user?: { id?: string; name?: string | null } | null;
  createdAt: string;
}

interface RatingsPayload {
  id: string;
  title?: string;
  avgRating?: number | string | null;
  averageRating?: number | string | null;
  ratingCount?: number;
  ratings?: RatingEntry[];
}

export interface ResourceRatingSectionProps {
  resourceId: string;
  initialAverageRating?: number | string | null;
  initialRatingCount?: number;
  onSummaryChange?: (summary: { avgRating: number; ratingCount: number }) => void;
}

function parseAvgRating(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function StarRow({ score }: { score: number }) {
  const rounded = Math.round(score);
  return (
    <span
      className="inline-flex items-center gap-0.5 text-unverified"
      aria-hidden="true"
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={[
            "h-3.5 w-3.5",
            value <= rounded ? "fill-current" : "text-border-strong",
          ].join(" ")}
          strokeWidth={1.6}
        />
      ))}
    </span>
  );
}

export function ResourceRatingSection({
  resourceId,
  initialAverageRating = null,
  initialRatingCount = 0,
  onSummaryChange,
}: ResourceRatingSectionProps) {
  const { user, isVerified } = useAuth();
  const groupName = useId();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [avgRating, setAvgRating] = useState<number>(() =>
    parseAvgRating(initialAverageRating)
  );
  const [ratingCount, setRatingCount] = useState<number>(initialRatingCount);
  const [ratings, setRatings] = useState<RatingEntry[]>([]);

  const [score, setScore] = useState<number | null>(null);
  const [review, setReview] = useState("");
  const [hasMyRating, setHasMyRating] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const fetchRatings = useCallback(async () => {
    try {
      const res = await apiClient<ApiEnvelope<RatingsPayload> | RatingsPayload>(
        `/resources/${encodeURIComponent(resourceId)}/ratings`,
        { suppressSlowBanner: true }
      );
      const data =
        "data" in res && res.data ? res.data : (res as RatingsPayload);
      const nextAvg = parseAvgRating(data.avgRating ?? data.averageRating);
      const nextCount = Number(data.ratingCount ?? data.ratings?.length ?? 0);
      const nextList = Array.isArray(data.ratings) ? data.ratings : [];

      setAvgRating(nextAvg);
      setRatingCount(Number.isFinite(nextCount) ? nextCount : 0);
      setRatings(nextList);
      setLoadError(null);
      onSummaryChange?.({
        avgRating: nextAvg,
        ratingCount: Number.isFinite(nextCount) ? nextCount : 0,
      });

      if (user) {
        const mine = nextList.find(
          (entry) =>
            (entry.userId && entry.userId === user.id) ||
            (entry.user?.id && entry.user.id === user.id)
        );
        if (mine) {
          setScore(mine.score);
          setReview(mine.review ?? "");
          setHasMyRating(true);
        }
      }
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Could not load Resource Ratings."
      );
    } finally {
      setLoading(false);
    }
  }, [resourceId, user, onSummaryChange]);

  useEffect(() => {
    setLoading(true);
    void fetchRatings();
  }, [fetchRatings]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedback(null);

    if (score === null || score < 1 || score > 5) {
      setFeedback({
        tone: "error",
        message: "Select a score from 1 to 5 before saving.",
      });
      return;
    }

    setSubmitting(true);
    try {
      await apiClient(`/resources/${encodeURIComponent(resourceId)}/ratings`, {
        method: "PUT",
        body: JSON.stringify({
          score,
          review: review.trim() || null,
        }),
      });
      setHasMyRating(true);
      setFeedback({
        tone: "success",
        message: "Your Resource Rating has been saved.",
      });
      await fetchRatings();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not save your Resource Rating.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async () => {
    setFeedback(null);
    setRemoving(true);
    try {
      await apiClient(`/resources/${encodeURIComponent(resourceId)}/ratings`, {
        method: "DELETE",
      });
      setScore(null);
      setReview("");
      setHasMyRating(false);
      setFeedback({
        tone: "success",
        message: "Your Resource Rating has been removed.",
      });
      await fetchRatings();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not remove your Resource Rating.",
      });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <section
      aria-labelledby="resource-ratings-heading"
      className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-6"
    >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h2
            id="resource-ratings-heading"
            className="font-serif text-xl font-medium tracking-tight text-ink"
          >
            Resource Rating
          </h2>
          <p className="text-xs leading-relaxed text-ink-muted">
            Rate the clarity and usefulness of this resource file.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {ratingCount > 0 ? (
            <>
              <span className="font-mono text-2xl font-medium text-ink tabular-nums">
                {avgRating.toFixed(1)}
              </span>
              <div className="space-y-0.5">
                <StarRow score={avgRating} />
                <p className="text-xs text-ink-muted tabular-nums">
                  {ratingCount} {ratingCount === 1 ? "rating" : "ratings"}
                </p>
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-muted">No ratings yet</p>
          )}
        </div>
      </div>

      {!user ? (
        <Banner tone="info">
          <p>
            <Link
              to="/login"
              className="font-medium text-accent hover:text-accent-hover hover:underline"
            >
              Log in
            </Link>{" "}
            with a verified account to leave a Resource Rating.
          </p>
        </Banner>
      ) : !isVerified ? (
        <Banner tone="warning">
          <p>
            <Link
              to="/verify-email"
              className="font-medium text-ink underline hover:text-accent"
            >
              Verify your email
            </Link>{" "}
            to rate this Study Resource.
          </p>
        </Banner>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {feedback ? (
            <Banner tone={feedback.tone}>
              <p>{feedback.message}</p>
            </Banner>
          ) : null}

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-ink">
              Your score <span className="text-danger">*</span>
            </legend>
            <div className="flex flex-wrap items-center gap-2">
              {[1, 2, 3, 4, 5].map((value) => {
                const isSelected = score === value;
                const isFilled = score !== null && value <= score;
                const inputId = `${groupName}-score-${value}`;

                return (
                  <label
                    key={value}
                    htmlFor={inputId}
                    className={[
                      "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                      "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
                      isSelected
                        ? "border-accent bg-accent-soft text-accent"
                        : isFilled
                          ? "border-unverified-border bg-unverified-soft/60 text-ink"
                          : "border-border-strong bg-surface text-ink-secondary hover:bg-subtle hover:text-ink",
                    ].join(" ")}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name={groupName}
                      value={value}
                      checked={isSelected}
                      onChange={() => {
                        setScore(value);
                        setFeedback(null);
                      }}
                      className="sr-only"
                    />
                    <Star
                      className={[
                        "h-4 w-4 shrink-0",
                        isFilled ? "fill-unverified text-unverified" : "text-ink-muted",
                      ].join(" ")}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">
                      {value} {value === 1 ? "star" : "stars"}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <TextAreaField
            label="Short review"
            value={review}
            onChange={(e) => {
              setReview(e.target.value);
              setFeedback(null);
            }}
            hint="Comment on scan legibility, completeness, or answer key accuracy."
            rows={2}
            maxLength={500}
            optional
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={submitting || removing}>
              {submitting
                ? "Saving..."
                : hasMyRating
                  ? "Update rating"
                  : "Save rating"}
            </Button>

            {hasMyRating ? (
              <Button
                type="button"
                variant="ghost"
                disabled={submitting || removing}
                onClick={() => void handleRemove()}
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                <span>{removing ? "Removing..." : "Remove my rating"}</span>
              </Button>
            ) : null}
          </div>
        </form>
      )}

      <div className="space-y-3 border-t border-border pt-5">
        <h3 className="text-sm font-medium text-ink">Recent ratings</h3>

        {loading ? (
          <div className="space-y-3" aria-label="Loading ratings">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : loadError ? (
          <Banner tone="error">
            <p>{loadError}</p>
          </Banner>
        ) : ratings.length === 0 ? (
          <p className="rounded-lg border border-border bg-subtle/60 px-4 py-4 text-sm text-ink-muted">
            No one has rated this Study Resource yet.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {ratings.map((entry) => (
              <li key={entry.id} className="space-y-1.5 px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-medium text-ink">
                      {entry.user?.name || "Student"}
                    </span>
                    <StarRow score={entry.score} />
                    <span className="font-mono text-xs text-ink-muted tabular-nums">
                      {entry.score}/5
                    </span>
                  </div>
                  <time
                    dateTime={entry.createdAt}
                    className="text-xs text-ink-muted tabular-nums"
                  >
                    {formatDate(entry.createdAt)}
                  </time>
                </div>
                {entry.review ? (
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    {entry.review}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default ResourceRatingSection;
