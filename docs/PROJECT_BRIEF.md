# Project brief: CampArc (Study Resource Platform)

Where this brief and an older document (`docs/SRS.md`) disagree, this brief wins. Where this brief and the code disagree, verify against the repo first.

## Goal
**CampArc** is a permanent, searchable, trusted archive for university past exams and notes that later grows into a study and practice platform. Today, study materials are scattered across Telegram bots and chats. It also serves as my flagship portfolio project for freelance/remote work. Zero running cost for now; must work reliably in Ethiopia.

## Current state (verified against repo)
- **API**: Express 5 (currently CommonJS JS), Prisma 7 (`adapter-pg`, `node --import tsx`), Postgres, Cloudinary (10 MB uploads). Hosted on Render (`npm start`).
- **Client**: Vite + React 19, `react-router-dom` v7, Tailwind v4, Context API. Hosted on Vercel.
- **Auth**: JWT Bearer token in `localStorage` (currently `15m` expiry with no refresh endpoint — to bump to `7d` in v1).
- **Built**: Backend routes for `health`, `auth`, `users/me`, `courses`, `resources` (note: `POST /api/resources` has a `ReferenceError` on `include: formatResource(newResource)` to fix in Step 0), `ratings`, `tags`. Frontend routes for `/courses`, `/login`, `/signup`.
- **Safety verified**: No `.env` files exist in Git history or tracked files. Local Postgres matches all 3 migrations; Neon DB and live Cloudinary PDF delivery still need live verification in Step 0.

## Safety rules
- Apply migrations to Neon with `prisma migrate deploy` only. Never reset the Neon database.
- Secrets stay in `.env`, outside Git and outside chat.

## Decided
- **Code ownership**: AI writes all feature code, tests, and architecture; I review, test, and direct.
- **App name**: **CampArc** (working brand name, easy to update later).
- **Launch target**: One university, starting with **Computer Science (CS)** first.
- **Community structure**: `Department ↔ Course` (many-to-many; a course can belong to multiple departments). Only **Admins** create departments and courses. Multi-university (`University / College`) hierarchy is parked until a second university requests to join.
- **Post types at launch**: **Study Resources** only (`past_exam`, `notes`, `slides`, `other`). Discussions, Q&A threads, requests, and announcements are parked for v2+.
- **Language**: English UI; file uploads accept any language (v2 OCR/search will target English first).
- **Teachers**: `teacherName` is metadata/filter on a resource (alongside `academicYear`, `semester`, and `examType`). Star ratings and rants about teachers are forbidden; ratings apply strictly to **Study Resources**.
- **Public browsing vs. login**: Unauthenticated visitors can browse departments/courses, search/filter resources, and view/download PDFs. Verified login is required to upload, rate, or report.
- **Auth & email verification**:
  - Signup allows configured `STUDENT_EMAIL_DOMAINS` (env var) verified via a 6-digit hashed code (10-min expiry, 5 tries) sent via **Brevo HTTP API** from a free student `.me` domain, with an optional personal backup email.
  - Admin manual-verify fallback exists in case local university mail servers drop or delay verification emails.
  - Graduates without a student email register via an **Alumni Request** queue (graduation year, department, note) for manual **Admin** or **Moderator** approval.
  - JWT access token lifetime bumped to `7d` for v1 (refresh token rotation deferred to v2).
- **Moderation & roles**: Three roles — `student`, `moderator` (course/department-scoped), and `admin`. Uploads publish immediately as `Unverified`; moderators promote to `Verified` or hide/reject; verified users can submit a `Report`; admins can trigger instant takedown.
- **Stack timing**: **TypeScript (convert existing JS/JSX to TS/TSX) + automated tests + GitHub Actions CI now** (before new v1 features). Docker after v1 screens; job queue + Redis with AI (v2); Socket.io and Meilisearch only when needed.
- **v2+ AI rules (locked)**: Gemini free tier only; course material only (zero student PII/emails sent to Gemini); generate-once/cache results; every answer must cite source resource and page (or refuse).

## v1 Scope ("Done when" checklist)
1. **Step 0 — Pre-flight checks & bug fixes**: Verify Neon migrations (`migrate deploy`), enable Cloudinary PDF delivery + unique `publicId`s, fix `POST /api/resources` bug, bump JWT to `7d`.
   - *Done when*: A test PDF uploads and downloads cleanly on the live Vercel + Render + Neon + Cloudinary stack.
2. **TypeScript, tests & CI**: Migrate `server/` (JS → TS) and `client/` (JSX → TSX), add unit/integration tests (auth, permissions, rating math, duplicate hash blocking, verification codes), and configure GitHub Actions CI.
   - *Done when*: `tsc --noEmit`, automated tests, and production builds pass locally and in CI with no JS/JSX source files remaining.
3. **v1 Data model & archive API**: Add `Department` ↔ `Course`, `Resource` archive fields (`academicYear`, `semester`, `examType`, `teacherName`, `contentHash`, `verificationStatus`, `verifiedById`), `EmailVerificationCode`, `AlumniRequest`, and `Report`. Reject duplicate files by SHA-256 `contentHash` and return a link to the existing resource.
   - *Done when*: Migrations apply cleanly via `migrate deploy`, duplicate uploads return `409` with the existing resource reference, and archive filters work end-to-end.
4. **University email verification & alumni queue**: Implement Brevo 6-digit code verification, `STUDENT_EMAIL_DOMAINS` check, personal backup email, admin manual-verify fallback, and the alumni approval queue.
   - *Done when*: A student signs up, verifies by code, and can write; unverified users cannot upload/rate/report; an admin can approve a queued alumnus or manually verify a user.
5. **Post-moderation, reports & takedowns**: Implement `Unverified` → `Verified` promotion, course/department-scoped moderator permissions, user reports, and instant admin takedown.
   - *Done when*: New uploads render with an `Unverified` badge immediately, moderators can verify or hide them, and an admin takedown immediately removes a file from public views.
6. **v1 Frontend & in-browser PDF viewer**: Build login/signup/verification/alumni pages, department & course archive view (grouped by year, semester, exam type, showing missing exams), resource detail with in-browser PDF viewer (+ download fallback) and 1–5 resource ratings, upload flow, search/filter bar, and moderator/admin screens.
   - *Done when*: A classmate on mobile or desktop can browse, filter by year/teacher, read a PDF in-browser, sign up, upload a paper, and rate it without help.

## Pre-launch gate (non-code)
- Confirm with the CS department that sharing past exams is permitted before inviting classmates publicly (takedown flow in v1 covers any individual paper objections).

## Parked for v2+ (in priority order)
- **R2 (Intelligence)**: `FR-03` OCR for scans, `FR-02` full-text search inside pages (`ResourcePage`), `FR-13` smart upload, `FR-04` exam topic insights, `FR-05` ask this course (RAG with page citations).
- **R3 (Learning)**: `FR-06` practice mode, `FR-08` spaced review, `FR-09` request board, `FR-10` solutions per question, plus post types (`question`, `discussion`, `announcement`).
- **Later**: `FR-11` mock exam, `FR-12` study plan, `FR-16` Telegram bot, `FR-17` offline mode, `FR-18` contributor profiles, `FR-19` summaries, `FR-20` impact dashboard, and multi-university onboarding.
