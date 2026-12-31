# Study Resource Platform: Software Requirements Specification
  
**Notice : docs/SRS.md is the older spec. Use it for detail, but PROJECT_BRIEF.md wins when they disagree.**

Draft 1.0 · 27 December 2026
 
## 1. Introduction
 
**Purpose.** This document defines what the platform must do, in what order, and how we know each part works. It is written for the developer, any coding agent working on the repo, and technical reviewers.
 
**Problem.** At the target campus, past exams and notes are scattered across Telegram bots and chats. They are hard to search, hard to trust and easy to lose when a batch graduates. Owning a file is also not the same as studying it.
 
**Vision.** A permanent, verified, searchable course archive that turns past exams into practice. AI helps students find and test, and every AI answer points to a real page.
 
**Scope.** Web app for one university, starting with the CS program. Zero running cost on free tiers. Out of scope: payments, live chat, video, native mobile apps.
 
## 2. Users and constraints
 
| User | Needs |
| --- | --- |
| Visitor | Browse courses and see what exists |
| Student (18+) | Find, upload, rate, practise, ask |
| Course moderator | Approve uploads, fix AI mistakes, handle reports |
| Admin | Manage courses, roles, takedowns, usage |
 
**Constraints**
 
- One developer, free tiers only.
- Existing stack: Express 5 (CommonJS), Prisma 7, Neon Postgres, Cloudinary, Vite + React, Tailwind v4, JWT Bearer auth. Render API, Vercel client.
- The API sleeps after 15 idle minutes on Render free and takes about a minute to wake.
- Neon free gives 1 GB storage and 100 CU-hours per project per month.
- Gemini free tier content can be used by Google and read by human reviewers, so no personal or sensitive data is sent to it.
 
**Assumptions to confirm**
 
- Sharing past exams is allowed by the department.
- Most papers are in English.
- Classmates will upload if asked and if the archive already has content.
 
## 3. Current state (baseline)
 
Backend routes exist for auth, courses, resource upload/list/detail/delete, ratings and tags. The courses page is deployed. Still to build: resource list, detail, login/signup, upload, rating, search UI and admin screens. **The baseline frontend comes before any feature below.**
 
### 3.1 Release gate
 
- [ ] `server/.env` is not in GitHub. If it ever was, rotate the database password and all keys.
- [ ] Migrations are applied to Neon with `migrate deploy` only, and checksums match.
- [ ] A PDF downloads on the live site. Cloudinary free accounts block PDF delivery until it is allowed in Security settings.
- [ ] Upload, rating and tag filter work on the live API.
- [ ] Admin course creation and rating update/delete are tested.
 
## 4. Functional requirements
 
IDs follow value rank: FR-01 matters most. Build order is in section 9 and differs because of dependencies. Effort: S small, M medium, L large.
 
| ID | Feature | Requirement | Done when | Effort |
| --- | --- | --- | --- | --- |
| FR-01 | Course archive | Each course shows resources by year, semester and exam type, and shows what is missing | A student sees at a glance which finals and mids exist | M |
| FR-02 | Search inside files | Full-text search over page text, not only titles | A phrase from page 7 returns that file and page | M |
| FR-03 | OCR for scans | Read text from scanned papers and phone photos | A photographed exam becomes searchable; low-confidence pages are flagged | M |
| FR-04 | Exam insights | Extract questions, group by topic, count across years | A course shows top topics with links to the source questions | L |
| FR-05 | Ask this course | Answer questions from the course’s files only, with page citations | Every answer cites pages, or says the files do not cover it | L |
| FR-06 | Practice mode | Practise past questions, reveal a solution, mark yourself | A session of 10 questions records each result | M |
| FR-07 | Trust and moderation | Upload queue, verified badge, report, takedown | New uploads are hidden until approved or from a trusted uploader | M |
| FR-08 | Spaced review | Missed questions return on a schedule | A “due today” list appears on the home page | M |
| FR-09 | Request board | Ask for a missing paper, upvote, get notified | A matching approved upload closes the request | S |
| FR-10 | Solutions per question | Students post, vote and correct solutions | Best solution shows first; AI drafts are clearly labelled | M |
| FR-11 | Mock exam | Timed paper built from a course’s topic pattern | A student takes a mock and sees weak topics | M |
| FR-12 | Study plan | Daily tasks from exam date and weak topics | The plan updates after a missed day | M |
| FR-13 | Smart upload | Suggest title, course, year, type and tags from the file | Uploader confirms or edits before saving | S |
| FR-14 | Duplicate detection | Hash each file and reject copies | The same file uploaded twice links to the first | S |
| FR-15 | In-browser viewer | Read PDFs in the app and open a cited page | A citation opens the right page | M |
| FR-16 | Telegram bot | Search, get files, daily question | A search in Telegram returns the same results as the web | M |
| FR-17 | Low-data offline mode | Installable app that saves chosen files | A saved paper opens with no connection | M |
| FR-18 | Contributor profiles | Show uploads, helpful votes and badges | Points come only from approved uploads | S |
| FR-19 | Summaries | Key concepts per resource, generated once | Stored, labelled as AI, editable by moderators | S |
| FR-20 | Impact dashboard | Active users, downloads, searches with no result, AI usage | Admin can export the numbers | S |
 
## 5. Non-functional requirements
 
| Area | Requirement |
| --- | --- |
| Security | Zod validation on all input, rate limits, ownership checks, file type and size checks (10 MB), no secrets in Git |
| Token risk | JWT sits in localStorage, so never render user or AI text as raw HTML |
| Privacy | Only course material goes to the AI. No names, emails or IDs. Uploaders confirm the file has no personal data |
| Performance | Lists respond under 1 s when the server is awake; the UI shows a wake-up state during cold start |
| Resilience | If AI quota is used up, browsing, search and download still work |
| Accessibility | Keyboard use, labelled controls, readable contrast, works on small phones |
| Testing | Tests for rating math, permissions, review scheduling and the job retry path |
| Continuity | At least one co-admin, monthly database export, written handover so the archive outlives its author |
 
## 6. Architecture
 
```
React client (Vercel)
        |
        v
Express API (Render) ---> Cloudinary (files)
        |
        +---> Neon Postgres: data, full-text index, vectors (pgvector), jobs
        |
        +---> Gemini free tier: OCR, embeddings, structured extraction, answers
```
 
**Processing pipeline:** upload, hash check, save, queue job, extract text, OCR pages with little text, split by page, embed, extract questions, tag topics, moderator approves.
 
The queue is a `Job` table processed by the API, because a sleeping free server loses work held in memory. Every step is safe to retry.
 
### 6.1 Data model additions
 
| Table | Main fields |
| --- | --- |
| Resource (new columns) | year, semester, examType, contentHash, status, verifiedById |
| ResourcePage | resourceId, pageNo, text, search vector |
| Chunk | resourceId, pageNo, text, embedding vector(768) |
| Topic | courseId, name |
| Question | resourceId, pageNo, number, text, topicId, approved |
| ReviewCard | userId, questionId, dueAt, interval |
| Solution | questionId, userId, body, votes |
| Request | courseId, userId, description, status |
| Report | resourceId, userId, reason, status |
| Job | type, resourceId, status, attempts, lastError |
 
Prisma has no native vector type: declare it `Unsupported("vector(768)")` and query with raw SQL. 768 dimensions keeps storage small and stays under the HNSW limit of 2,000.
 
### 6.2 API additions
 
| Endpoint | Purpose |
| --- | --- |
| GET /api/search?q=&course= | Search page text (FR-02) |
| GET /api/courses/:id/insights | Topic counts (FR-04) |
| POST /api/courses/:id/ask | Cited answer (FR-05) |
| GET /api/courses/:id/practice | Question set (FR-06) |
| POST /api/reviews/:questionId | Record result (FR-08) |
| POST /api/resources/:id/report | Report (FR-07) |
| GET, POST /api/requests | Request board (FR-09) |
 
All keep the current `{ success, message, data }` shape.
 
## 7. AI design rules
 
1. Generate once, store, reuse. A summary or question set is never regenerated per visitor.
2. Search first (full-text plus vector, filtered by course), then answer only from what was found.
3. Cite resource and page. Refuse when nothing relevant is found.
4. Treat uploaded text as untrusted data. The model gets no tools and cannot change anything.
5. Limit each user’s daily AI requests. Read real quotas in Google AI Studio.
6. Keep the provider behind one module so it can be swapped.
7. Test with 30 hand-written questions whose correct page is known. Record how often search finds that page, and rerun after every change.
 
## 8. Risks
 
| Risk | Response |
| --- | --- |
| Empty archive, nobody returns | Seed 3 to 5 courses fully before inviting anyone |
| Exam sharing not permitted | Ask the department early; support takedown |
| Wrong AI answers or topics | Citations, moderator approval, report button |
| Free limits change or run out | Cache results, per-user limits, graceful fallback |
| Database fills up | Rough estimate: 1,000 documents fit; monitor size monthly |
| Too much scope | Do not start a release until the previous one has users |
 
## 9. Release plan
 
| Release | Contents | Exit check |
| --- | --- | --- |
| R0 | Release gate, baseline frontend, validation, rate limits, tests | A classmate uploads and downloads without help |
| R1: Archive | FR-01, 07, 14, 02, 15 | 3 to 5 courses seeded, 20 real users |
| R2: Intelligence | FR-03, 13, 04, 05 | Retrieval test passes 24 of 30 |
| R3: Learning | FR-06, 08, 09, 10 | Students return during exam weeks |
| Later | FR-11, 12, 16 to 20 | Only when users ask |
 
## 10. Success measures (proposed targets)
 
| Measure | Target after one exam season |
| --- | --- |
| Registered students | 100 |
| Approved resources | 200 across 10 courses |
| Users returning within 7 days | 30% |
| Searches that return something useful | 80% |
| Running cost | 0 |
 
## 11. Open questions
 
- Who can approve permission to share past exams?
- Who will be the first co-moderator?
- Are any materials in a language other than English?
- Should access be limited to university email addresses?
 
## 12. Sources
 
Checked 27 December 2026. Free limits change, so recheck before building.
 
- [Render free services](https://render.com/docs/free.md)
- [Neon free plan limits](https://neon.com/faqs/free-plan-limits-and-quotas)
- [Cloudinary PDF delivery](https://cloudinary.com/documentation/image_delivery_options.md)
- [Gemini API pricing](https://aistudio.google.com/docs/pricing)
- [Gemini API terms](https://ai.google.dev/gemini-api/terms-archive/terms_09_25_25?authuser=1)
 