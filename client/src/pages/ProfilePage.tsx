import { Settings } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import { ArchAvatar } from "../components/ArchAvatar";
import { BadgeStamp } from "../components/BadgeStamp";
import {
  Banner,
  CodePill,
  Skeleton,
  VerificationBadge,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import type { ApiEnvelope, ContributorProfileResponse } from "../types/api";

type ProfileTab = "resources" | "posts" | "comments" | "badges";

const PROFILE_TABS: ReadonlyArray<{ id: ProfileTab; label: string }> = [
  { id: "resources", label: "Study Resources" },
  { id: "posts", label: "Q&A & Requests" },
  { id: "comments", label: "Comments" },
  { id: "badges", label: "Badges" },
];

export default function ProfilePage() {
  const { id = "" } = useParams<{ id: string }>();
  const { user: currentUser } = useAuth();
  const [profile, setProfile] = useState<ContributorProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>("resources");
  const tabRefs = useRef<Partial<Record<ProfileTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await apiClient<ApiEnvelope<ContributorProfileResponse>>(
          `/users/${encodeURIComponent(id)}/profile`
        );
        if (!cancelled) setProfile(res.data);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load Contributor Profile."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (index + 1) % PROFILE_TABS.length;
    else if (e.key === "ArrowLeft")
      next = (index - 1 + PROFILE_TABS.length) % PROFILE_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = PROFILE_TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    const target = PROFILE_TABS[next].id;
    tabRefs.current[target]?.focus();
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-5 py-4">
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-8">
        <Banner tone="error" title="Profile unavailable">
          <p>{error ?? "This Contributor Profile could not be found."}</p>
        </Banner>
        <Link to="/courses" className="text-sm font-medium text-accent hover:underline">
          Browse Courses
        </Link>
      </div>
    );
  }

  const isOwnProfile = Boolean(currentUser && currentUser.id === profile.user.id);
  const earnedBadges = profile.badges.filter((badge) => badge.earned);

  return (
    <div className="mx-auto max-w-5xl space-y-6 py-2 sm:py-4">
      <header className="overflow-hidden rounded-2xl border border-border bg-surface">
        {/* Quiet arch-rule top band echoing BrandMark.tsx */}
        <div className="h-2.5 bg-accent" />
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <ArchAvatar
                config={profile.user.avatarConfig}
                size="xl"
                alt={`${profile.user.name}'s ArchAvatar`}
              />
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
                    {profile.user.name}
                  </h1>
                  {profile.user.role === "admin" ? (
                    <span className="rounded-md border border-accent-border bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
                      Admin
                    </span>
                  ) : profile.user.role === "moderator" ? (
                    <span className="rounded-md border border-accent-border bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
                      Moderator
                    </span>
                  ) : null}
                  {profile.user.isAlumnus ? (
                    <span className="rounded-md border border-border bg-subtle px-2 py-0.5 text-xs font-medium text-ink-secondary">
                      Alumnus
                    </span>
                  ) : null}
                </div>

                {profile.user.displayTag ? (
                  <p className="font-mono text-xs text-ink-muted">
                    {profile.user.displayTag}
                  </p>
                ) : null}

                {profile.user.bio ? (
                  <p className="max-w-xl text-sm leading-relaxed text-ink-secondary">
                    {profile.user.bio}
                  </p>
                ) : (
                  <p className="text-sm text-ink-muted">
                    No contributor note added yet.
                  </p>
                )}

                {earnedBadges.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {earnedBadges.slice(0, 4).map((badge) => (
                      <BadgeStamp key={badge.id} badge={badge} compact />
                    ))}
                    {earnedBadges.length > 4 ? (
                      <span className="inline-flex items-center rounded-md border border-border bg-subtle px-2 py-1 font-mono text-xs text-ink-muted tabular-nums">
                        +{earnedBadges.length - 4}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {isOwnProfile ? (
              <Link
                to="/settings/profile"
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-border-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
              >
                <Settings className="h-4 w-4 text-ink-secondary" strokeWidth={1.6} aria-hidden="true" />
                <span>Edit profile & avatar</span>
              </Link>
            ) : null}
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-ink-muted">Verified uploads</dt>
              <dd className="mt-0.5 font-mono text-xl font-medium text-ink tabular-nums">
                {profile.stats.verifiedUploads}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Helpful solutions</dt>
              <dd className="mt-0.5 font-mono text-xl font-medium text-ink tabular-nums">
                {profile.stats.helpfulSolutions}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Requests fulfilled</dt>
              <dd className="mt-0.5 font-mono text-xl font-medium text-ink tabular-nums">
                {profile.stats.requestsFulfilled}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Helpful upvotes</dt>
              <dd className="mt-0.5 font-mono text-xl font-medium text-ink tabular-nums">
                {profile.stats.totalUpvotes}
              </dd>
            </div>
          </dl>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Contributor profile sections"
        className="hide-scrollbar flex items-center gap-1 overflow-x-auto border-b border-border"
      >
        {PROFILE_TABS.map((tab, index) => {
          const isSelected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`profile-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={[
                "relative inline-flex min-h-11 shrink-0 cursor-pointer items-center whitespace-nowrap px-3.5 py-2 text-sm font-medium transition-colors",
                isSelected
                  ? "text-accent after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-accent"
                  : "text-ink-secondary hover:text-ink",
              ].join(" ")}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "resources" ? (
        <div role="tabpanel" aria-labelledby="profile-tab-resources">
          {profile.resources.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-ink-muted">
              No public Study Resources uploaded yet.
            </p>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {profile.resources.map((resource) => (
                <div
                  key={resource.id}
                  className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CodePill>{resource.course.code}</CodePill>
                      <VerificationBadge status={resource.verificationStatus} />
                    </div>
                    <Link
                      to={`/resources/${resource.id}`}
                      className="block text-base font-medium text-ink hover:text-accent"
                    >
                      {resource.title}
                    </Link>
                  </div>
                  <div className="shrink-0 font-mono text-xs text-ink-muted tabular-nums">
                    {resource.commentCount} comments
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : activeTab === "posts" ? (
        <div role="tabpanel" aria-labelledby="profile-tab-posts">
          {profile.posts.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-ink-muted">
              No Course Posts published yet.
            </p>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {profile.posts.map((post) => (
                <div
                  key={post.id}
                  className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <CodePill>{post.course.code}</CodePill>
                    <Link
                      to={`/posts/${post.id}`}
                      className="block text-base font-medium text-ink hover:text-accent"
                    >
                      {post.title}
                    </Link>
                  </div>
                  <div className="shrink-0 font-mono text-xs text-ink-muted tabular-nums">
                    {post.upvotesCount} upvotes · {post.commentsCount} replies
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : activeTab === "comments" ? (
        <div role="tabpanel" aria-labelledby="profile-tab-comments">
          {profile.comments.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-ink-muted">
              No Discussion Comments posted yet.
            </p>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {profile.comments.map((comment) => (
                <div key={comment.id} className="space-y-1.5 px-4 py-3.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <CodePill>{comment.resource.course.code}</CodePill>
                    <Link
                      to={
                        comment.pageNo
                          ? `/resources/${comment.resource.id}?page=${comment.pageNo}#discussion`
                          : `/resources/${comment.resource.id}#discussion`
                      }
                      className="font-medium text-accent hover:underline"
                    >
                      {comment.resource.title}
                    </Link>
                    {comment.pageNo ? (
                      <span className="font-mono text-ink-muted tabular-nums">
                        p. {comment.pageNo}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-sm text-ink-secondary">{comment.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          aria-labelledby="profile-tab-badges"
          className="grid gap-3 sm:grid-cols-2"
        >
          {profile.badges.map((badge) => (
            <BadgeStamp key={badge.id} badge={badge} />
          ))}
        </div>
      )}
    </div>
  );
}
