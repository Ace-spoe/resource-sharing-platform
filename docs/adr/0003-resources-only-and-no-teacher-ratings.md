# Study resources only at launch and no teacher ratings

CampArc v1 supports **Study Resources** (`past_exam`, `notes`, `slides`, `other`) only, treats `teacherName` strictly as filterable metadata, and forbids ratings or rants about teachers.

## Considered Options
- **Reddit-style multi-post-type communities + teacher ratings**: supports `discussion`, `question`, `request`, and `announcement` threads plus instructor reviews. Rejected for v1 because empty forum feeds kill early retention and teacher ratings create campus backlash and takedown risk.
- **Focused resource archive with `Department ↔ Course`** (chosen): solves the immediate student need (finding past exams) while keeping schema clean to add requests/discussions or `University` multi-tenancy in v2+.
