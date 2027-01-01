# Resource-attached discussions, structured course Q&A, and contributor identity

We supersede ADR-0003's launch-only **Study Resource** limit for **CampArc v3 (R3: Community & Identity)** by adding resource-attached threaded **Discussion Comments**, structured **Course Posts** (`clarification`, `errata`, `solution`, `resource_request`), helpful upvotes, **Contributor Profiles**, earned **Badges**, and modular **ArchAvatars**.

## Considered Options
- **Keep v1/v2 read-and-rate only (ADR-0003 unchanged)**: avoids moderation load, but forces classmates back to Telegram chats for errata corrections, question walkthroughs, and missing-exam requests.
- **Open Reddit-style campus forums with anonymous posts and instructor reviews**: drives short-term noise, invites off-topic rants, and creates takedown and reputational risk for the university CS department.
- **Resource-anchored discussions, structured course Q&A, and earned archival identity (chosen)**: ties every thread to a **Study Resource** (with optional page deep-links) or a typed **Course Post**, rewards verified archival contributions with calm bookplate **Badges** and **ArchAvatar** accessories, and preserves zero-cost Postgres operation.

## What Is Allowed
- Threaded **Discussion Comments** attached to a non-`Taken Down` **Study Resource** (depth capped at 4, optional `pageNo` deep-link, flair tags `general`, `clarification`, `errata`, `solution`, upvotes, and accepted solutions).
- Structured **Course Posts** scoped to a **Course** (`clarification`, `errata`, `solution`, `resource_request`) with nested comments, upvotes, and linking a fulfilling **Study Resource** to a `resource_request`.
- Public **Contributor Profiles** showing safe public metadata only (zero emails or secrets), earned/locked **Badges**, verified archival counts, and modular inline-SVG **ArchAvatars** whose non-starter items are enforced server-side against earned **Badges**.
- **Reports** and **Moderator**/**Admin** soft-removal covering `resource_comment`, `course_post`, and `course_post_comment`.

## What Remains Forbidden
- Free-for-all rant, meme, or off-topic forums.
- Anonymous posts or unverified write access.
- Teacher star ratings or rants about instructors (`teacherName` stays strictly filterable metadata on **Study Resources**).
- Spammy karma leaderboards, live chat / WebSockets, and paid external services (zero Cloudinary/AI avatar uploads, zero Redis).

## Consequences
- Every discussion, profile, badge calculation, and course feed must exclude `Taken Down` **Study Resources** and soft-removed community items immediately (consistent with ADR-0001).
- Rate limiting for comments and posts reuses durable Postgres `ai_usage` minute buckets so free-tier restarts never reset limits.
- All new server and client code remains strict TypeScript/TSX with zero leftover `.js`/`.jsx` source files (ADR-0002).
