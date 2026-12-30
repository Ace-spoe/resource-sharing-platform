# CampArc

A permanent, searchable, trusted archive for university past exams and study notes, built first for a single university's Computer Science department.

## Language

**Department**:
An academic unit (such as Computer Science) that owns one or more **Courses**.
_Avoid_: Faculty, major, community

**Course**:
A university subject (such as `CSC101`) belonging to one or more **Departments** and containing **Study Resources**.
_Avoid_: Class, subject, channel

**Study Resource**:
An uploaded study file (such as a past exam, notes, or slides) attached to a **Course** with year, semester, and optional teacher metadata.
_Avoid_: Post, document, material, file

**Verification Status**:
The trust state of a **Study Resource**: `Unverified` (published immediately on upload), `Verified` (reviewed by a **Moderator** or **Admin**), or `Taken Down` (hidden from public views).
_Avoid_: Approval status, published state

**Resource Rating**:
A 1–5 score and optional review left by a verified user on a **Study Resource** (never on a teacher).
_Avoid_: Teacher rating, review, comment

**Visitor**:
An unauthenticated person who can browse **Courses** and view or download public **Study Resources**.
_Avoid_: Guest, anonymous user

**Student**:
A verified user with an active university email who can upload **Study Resources**, leave **Resource Ratings**, and submit **Reports**.
_Avoid_: Member, normal user

**Alumnus**:
A graduate without an active university email who gains **Student** write permissions after manual approval of an **Alumni Request**.
_Avoid_: Graduate, external user

**Moderator**:
A trusted user scoped to specific **Departments** or **Courses** who can verify **Study Resources**, edit metadata, and handle **Reports**.
_Avoid_: Sub-admin, reviewer

**Admin**:
A platform operator who creates **Departments** and **Courses**, assigns **Moderators**, approves **Alumni Requests**, and performs instant takedowns.
_Avoid_: Superuser, owner

**Alumni Request**:
A pending application from a graduate without a university email awaiting **Admin** or **Moderator** approval.
_Avoid_: Appeal, waitlist entry

**Report**:
A flag submitted by a verified user asking a **Moderator** or **Admin** to review or take down a **Study Resource**.
_Avoid_: Complaint, flag, ticket
