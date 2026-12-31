# Post-moderation with Verified badge over pre-moderation

We publish newly uploaded **Study Resources** immediately with an `Unverified` **Verification Status**, and let **Moderators** promote them to `Verified` or hide them via **Reports** and takedowns.

## Considered Options
- **Pre-moderation** (proposed in `docs/SRS.md`): hide every upload until a **Moderator** approves it. Rejected because a 1–3 person moderation team creates an exam-week bottleneck that makes upload look broken to classmates.
- **Post-moderation** (chosen): make uploads usable immediately while signaling trust via `Unverified` vs. `Verified` badges, backed by instant **Admin** takedown.

## Consequences
- Every resource view must display its **Verification Status** clearly so students know whether a file has been checked.
- Admin takedown must remove contested files from public lists and search immediately.
