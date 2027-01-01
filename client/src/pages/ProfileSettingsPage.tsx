import { ArrowLeft, Lock } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiClient, ApiError } from "../api/client";
import { ArchAvatar } from "../components/ArchAvatar";
import {
  Banner,
  Button,
  Skeleton,
  controlBaseClasses,
  controlStateClasses,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import type {
  ApiEnvelope,
  AvatarConfig,
  ContributorProfileResponse,
} from "../types/api";
import {
  AVATAR_CATALOG,
  AVATAR_SLOT_LABELS,
  BADGE_LABELS,
  resolveAvatarConfig,
  type AvatarSlotKey,
} from "../utils/archAvatar";

const SLOT_ORDER: readonly AvatarSlotKey[] = [
  "backdrop",
  "cloakColor",
  "eyes",
  "headwear",
  "prop",
  "pin",
];

export default function ProfileSettingsPage() {
  const { user, loading: authLoading, refreshUser } = useAuth();
  const [config, setConfig] = useState<AvatarConfig>(() =>
    resolveAvatarConfig(user?.avatarConfig)
  );
  const [bio, setBio] = useState(user?.bio ?? "");
  const [displayTag, setDisplayTag] = useState(user?.displayTag ?? "");
  const [earnedBadges, setEarnedBadges] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    async function load() {
      try {
        const res = await apiClient<ApiEnvelope<ContributorProfileResponse>>(
          `/users/${encodeURIComponent(user!.id)}/profile`
        );
        if (cancelled) return;
        setConfig(resolveAvatarConfig(res.data.user.avatarConfig));
        setBio(res.data.user.bio ?? "");
        setDisplayTag(res.data.user.displayTag ?? "");
        setEarnedBadges(
          new Set(res.data.badges.filter((b) => b.earned).map((b) => b.id))
        );
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            tone: "error",
            text:
              err instanceof ApiError
                ? err.message
                : "Could not load your current profile and unlocked Badges.",
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiClient("/users/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          bio: bio.trim() || null,
          displayTag: displayTag.trim() || null,
          avatarConfig: config,
        }),
      });
      await refreshUser();
      setFeedback({
        tone: "success",
        text: "Profile and ArchAvatar saved.",
      });
    } catch (err) {
      setFeedback({
        tone: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Could not save profile changes.",
      });
    } finally {
      setSaving(false);
    }
  }

  if (authLoading || loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 py-6">
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Banner tone="info" title="Sign in required">
          <p>
            <Link to="/login" className="font-medium text-accent hover:underline">
              Log in
            </Link>{" "}
            to customize your Contributor Profile and ArchAvatar.
          </p>
        </Banner>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-2 sm:py-4">
      <Link
        to={`/profile/${user.id}`}
        className="inline-flex items-center gap-1.5 text-sm text-ink-secondary transition-colors hover:text-accent"
      >
        <ArrowLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
        <span>Back to profile</span>
      </Link>

      <header className="space-y-1">
        <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
          Profile & ArchAvatar studio
        </h1>
        <p className="text-sm text-ink-secondary">
          Customize your public contributor note and unlock archival outfits by
          earning Badges through verified contributions.
        </p>
      </header>

      <form onSubmit={handleSave} className="space-y-6">
        <section className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5 sm:flex-row sm:items-start sm:p-6">
          <div className="flex flex-col items-center gap-2 sm:w-40">
            <ArchAvatar
              config={config}
              size="xl"
              alt="Live ArchAvatar preview"
              className="h-28 w-28"
            />
            <span className="font-mono text-xs text-ink-muted">Live preview</span>
          </div>

          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <label
                htmlFor="profile-display-tag"
                className="mb-1 block text-xs font-medium text-ink-secondary"
              >
                Display tag (max 40 characters)
              </label>
              <input
                id="profile-display-tag"
                type="text"
                maxLength={40}
                value={displayTag}
                onChange={(e) => setDisplayTag(e.target.value)}
                placeholder="e.g. CS Class of 2027"
                className={[controlBaseClasses, controlStateClasses(false), "text-sm"].join(" ")}
              />
            </div>

            <div>
              <label
                htmlFor="profile-bio"
                className="mb-1 block text-xs font-medium text-ink-secondary"
              >
                Short bio (max 280 characters)
              </label>
              <textarea
                id="profile-bio"
                rows={3}
                maxLength={280}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="What courses or notes you help maintain."
                className={[controlBaseClasses, controlStateClasses(false), "text-sm"].join(" ")}
              />
              <p className="mt-1 text-right font-mono text-xs text-ink-muted tabular-nums">
                {bio.length}/280
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-5 rounded-xl border border-border bg-surface p-5 sm:p-6">
          {SLOT_ORDER.map((slot) => (
            <div key={slot} className="space-y-2">
              <h2 className="font-sans text-sm font-semibold text-ink">
                {AVATAR_SLOT_LABELS[slot]}
              </h2>
              <div className="flex flex-wrap gap-2">
                {AVATAR_CATALOG[slot].map((option) => {
                  const isLocked =
                    option.requiredBadge !== null &&
                    !earnedBadges.has(option.requiredBadge);
                  const isSelected = config[slot] === option.id;

                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={isLocked}
                      aria-pressed={isSelected}
                      title={
                        isLocked && option.requiredBadge
                          ? `Earn "${BADGE_LABELS[option.requiredBadge]}" to unlock`
                          : option.label
                      }
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          [slot]: option.id,
                        }))
                      }
                      className={[
                        "inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        isLocked
                          ? "cursor-not-allowed border-border border-dashed bg-subtle/60 text-ink-muted opacity-75"
                          : isSelected
                          ? "cursor-pointer border-accent bg-accent-soft text-accent"
                          : "cursor-pointer border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink",
                      ].join(" ")}
                    >
                      {option.swatch ? (
                        <span
                          className="h-3.5 w-3.5 rounded-sm border border-ink/20"
                          style={{ backgroundColor: option.swatch }}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{option.label}</span>
                      {isLocked ? (
                        <Lock className="h-3 w-3 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        {feedback ? (
          <Banner tone={feedback.tone === "success" ? "success" : "error"}>
            <p>{feedback.text}</p>
          </Banner>
        ) : null}

        <div className="flex justify-end gap-3">
          <Link
            to={`/profile/${user.id}`}
            className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-subtle"
          >
            Cancel
          </Link>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}
