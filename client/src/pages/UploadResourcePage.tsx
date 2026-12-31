import { ArrowRight, FileText, ScanText, UploadCloud, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, apiClient } from "../api/client";
import {
  Banner,
  Button,
  FormField,
  SelectField,
  Skeleton,
  TextAreaField,
  TextField,
} from "../components/ui";
import { useAuth } from "../context/AuthContext";
import type {
  ApiEnvelope,
  Course,
  ExamType,
  ResourceSuggestData,
  ResourceType,
  Semester,
  StudyResource,
} from "../types/api";
import { formatFileSize } from "../utils/archive";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ACCEPTED_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "jpg",
  "jpeg",
  "png",
  "webp",
]);

const FILE_ACCEPT_ATTR =
  ".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,image/jpeg,image/png,image/webp";

const VALID_RESOURCE_TYPES: ReadonlySet<string> = new Set<ResourceType>([
  "past_exam",
  "notes",
  "slides",
  "other",
]);

const VALID_SEMESTERS: ReadonlySet<string> = new Set<Semester>([
  "semester_1",
  "semester_2",
  "summer",
]);

const VALID_EXAM_TYPES: ReadonlySet<string> = new Set<ExamType>([
  "midterm",
  "final",
  "quiz",
  "assignment",
  "other",
]);

interface DuplicateResourceInfo {
  id: string;
  title: string;
  courseId?: string;
  verificationStatus?: string;
  course?: {
    id: string;
    code: string;
    title: string;
  };
}

function isAllowedFile(file: File): boolean {
  if (file.type && ACCEPTED_MIME_TYPES.has(file.type.toLowerCase())) {
    return true;
  }
  const dotIndex = file.name.lastIndexOf(".");
  if (dotIndex === -1) return false;
  const ext = file.name.slice(dotIndex + 1).toLowerCase();
  return ACCEPTED_EXTENSIONS.has(ext);
}

function parseDuplicateFromError(err: ApiError): DuplicateResourceInfo | null {
  const data = err.data;
  if (!data || typeof data !== "object") return null;
  if (!("existingResource" in data)) return null;
  const candidate = (data as { existingResource?: unknown }).existingResource;
  if (!candidate || typeof candidate !== "object") return null;
  const record = candidate as Partial<DuplicateResourceInfo>;
  if (typeof record.id === "string" && typeof record.title === "string") {
    return {
      id: record.id,
      title: record.title,
      courseId: record.courseId,
      verificationStatus: record.verificationStatus,
      course: record.course,
    };
  }
  return null;
}

export function UploadResourcePage() {
  const { user, loading: authLoading, isVerified } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fileInputId = useId();
  const privacyInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialCourseId = searchParams.get("courseId") ?? "";
  const initialYear = searchParams.get("academicYear") ?? "";
  const rawSemester = searchParams.get("semester") ?? "";
  const initialSemester = VALID_SEMESTERS.has(rawSemester) ? rawSemester : "";
  const rawExamType = searchParams.get("examType") ?? "";
  const initialExamType = VALID_EXAM_TYPES.has(rawExamType) ? rawExamType : "";
  const rawResourceType = searchParams.get("resourceType") ?? "";
  const initialResourceType: ResourceType = VALID_RESOURCE_TYPES.has(
    rawResourceType
  )
    ? (rawResourceType as ResourceType)
    : "past_exam";

  const [courses, setCourses] = useState<Course[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [coursesError, setCoursesError] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [courseId, setCourseId] = useState(initialCourseId);
  const [resourceType, setResourceType] =
    useState<ResourceType>(initialResourceType);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [academicYear, setAcademicYear] = useState(initialYear);
  const [semester, setSemester] = useState(initialSemester);
  const [examType, setExamType] = useState(initialExamType);
  const [teacherName, setTeacherName] = useState("");
  const [tagsText, setTagsText] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<DuplicateResourceInfo | null>(
    null
  );
  const [suggesting, setSuggesting] = useState(false);
  const [suggestNotice, setSuggestNotice] = useState<{
    tone: "info" | "success";
    message: string;
  } | null>(null);
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !isVerified) {
      setCoursesLoading(false);
      return;
    }

    let cancelled = false;

    async function loadCourses() {
      try {
        const res = await apiClient<ApiEnvelope<Course[]> | { data?: Course[] }>(
          "/courses",
          { suppressSlowBanner: true }
        );
        if (!cancelled) {
          setCourses(res.data ?? []);
          setCoursesError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setCoursesError(
            err instanceof Error
              ? err.message
              : "Could not load Courses right now."
          );
        }
      } finally {
        if (!cancelled) {
          setCoursesLoading(false);
        }
      }
    }

    void loadCourses();

    return () => {
      cancelled = true;
    };
  }, [user, isVerified]);

  const selectFile = (candidate: File | null) => {
    setDuplicate(null);
    setError(null);
    setSuggestNotice(null);

    if (!candidate) {
      setFile(null);
      setFileError(null);
      return;
    }

    if (!isAllowedFile(candidate)) {
      setFile(null);
      setFileError(
        "Unsupported file type. Upload a PDF, Word, PowerPoint, JPEG, PNG, or WebP file."
      );
      return;
    }

    if (candidate.size > MAX_FILE_SIZE_BYTES) {
      setFile(null);
      setFileError("File exceeds the 10 MB upload limit.");
      return;
    }

    setFile(candidate);
    setFileError(null);
  };

  const handleSuggestFromFile = async () => {
    if (!file || suggesting) return;

    if (!privacyConfirmed) {
      setPrivacyError(
        "Confirm that this file contains no personal data before requesting suggestions."
      );
      setSuggestNotice({
        tone: "info",
        message:
          "Check the privacy confirmation checkbox below before sending this file for suggestions.",
      });
      return;
    }

    setPrivacyError(null);
    setSuggesting(true);
    setSuggestNotice(null);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("noPiiConfirmed", "true");

    try {
      const res = await apiClient<
        ApiEnvelope<ResourceSuggestData> | ResourceSuggestData
      >("/resources/suggest", {
        method: "POST",
        body: formData,
      });
      const payload =
        "data" in res && res.data ? res.data : (res as ResourceSuggestData);

      if (payload?.suggested) {
        if (payload.title?.trim()) {
          setTitle(payload.title.trim());
        }
        if (payload.courseId) {
          setCourseId(payload.courseId);
        }
        if (payload.academicYear?.trim()) {
          setAcademicYear(payload.academicYear.trim());
        }
        if (payload.semester && VALID_SEMESTERS.has(payload.semester)) {
          setSemester(payload.semester);
        }
        if (
          payload.resourceType &&
          VALID_RESOURCE_TYPES.has(payload.resourceType)
        ) {
          setResourceType(payload.resourceType);
        }
        if (payload.examType && VALID_EXAM_TYPES.has(payload.examType)) {
          setExamType(payload.examType);
        }
        if (Array.isArray(payload.tags) && payload.tags.length > 0) {
          setTagsText(payload.tags.slice(0, 5).join(", "));
        }
        setError(null);
        setSuggestNotice({
          tone: "info",
          message: "Suggested from file — review before uploading.",
        });
      } else {
        const reason = payload?.fallbackReason;
        const message =
          reason === "quota_exceeded"
            ? "Suggestion quota reached. Fill in the details manually to continue uploading."
            : reason === "ai_unavailable"
              ? "Automatic suggestions are unavailable right now. Fill in the details manually to continue uploading."
              : "Could not suggest details from this file. Fill in the details manually to continue uploading.";
        setSuggestNotice({ tone: "info", message });
      }
    } catch {
      setSuggestNotice({
        tone: "info",
        message:
          "Could not suggest details from this file. Fill in the details manually to continue uploading.",
      });
    } finally {
      setSuggesting(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    selectFile(e.target.files?.[0] ?? null);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    selectFile(e.dataTransfer.files?.[0] ?? null);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setDuplicate(null);

    if (!file) {
      setFileError("Attach a Study Resource file before uploading.");
      return;
    }

    if (!privacyConfirmed) {
      setPrivacyError(
        "Confirm that this file contains no personal data before uploading."
      );
      return;
    }

    if (!courseId) {
      setError("Select a Course for this Study Resource.");
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Enter a title for this Study Resource.");
      return;
    }

    const parsedTags = [
      ...new Set(
        tagsText
          .split(",")
          .map((tag) => tag.trim().toLowerCase())
          .filter(Boolean)
      ),
    ];

    if (parsedTags.length > 5) {
      setError("You can add at most 5 tags.");
      return;
    }
    if (parsedTags.some((tag) => tag.length > 30)) {
      setError("Each tag must be 30 characters or fewer.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("courseId", courseId);
    formData.append("resourceType", resourceType);
    formData.append("title", trimmedTitle);
    formData.append("noPiiConfirmed", "true");

    if (description.trim()) {
      formData.append("description", description.trim());
    }
    if (academicYear.trim()) {
      formData.append("academicYear", academicYear.trim());
    }
    if (semester) {
      formData.append("semester", semester);
    }
    if (examType) {
      formData.append("examType", examType);
    }
    if (teacherName.trim()) {
      formData.append("teacherName", teacherName.trim());
    }
    if (parsedTags.length > 0) {
      formData.append("tags", parsedTags.join(","));
    }

    setSubmitting(true);
    try {
      const res = await apiClient<ApiEnvelope<StudyResource> | StudyResource>(
        "/resources",
        {
          method: "POST",
          body: formData,
        }
      );
      const created =
        "data" in res && res.data ? res.data : (res as StudyResource);
      navigate(`/resources/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const existing = parseDuplicateFromError(err);
        if (existing) {
          setDuplicate(existing);
          return;
        }
        setError(
          err.message ||
            "This file already exists in the archive and cannot be uploaded again."
        );
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Could not upload this Study Resource. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 py-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-lg py-6 sm:py-10">
        <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h1 className="font-serif text-2xl font-medium tracking-tight text-ink">
              Sign in to upload a Study Resource
            </h1>
            <p className="text-sm leading-relaxed text-ink-secondary">
              You can browse Courses and download public Study Resources without
              an account. Uploading requires a verified Student or Alumnus
              account so we can keep the archive trustworthy.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              Log in
            </Link>
            <Link
              to="/signup"
              className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              Sign up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isVerified) {
    return (
      <div className="mx-auto w-full max-w-lg py-6 sm:py-10">
        <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h1 className="font-serif text-2xl font-medium tracking-tight text-ink">
              Verify your email before uploading
            </h1>
            <p className="text-sm leading-relaxed text-ink-secondary">
              Only verified accounts can upload Study Resources. Complete email
              verification to unlock uploads right away.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-subtle px-4 py-3 text-xs leading-relaxed text-ink-secondary">
            Graduated without an active university email? If you submitted an{" "}
            <span className="font-medium text-ink">Alumni Request</span>, your
            account will be unlocked as soon as an Admin or Moderator approves
            it.
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/verify-email"
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              Verify email
            </Link>
            <Link
              to="/alumni"
              className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              Alumni Request
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl py-2 sm:py-6">
      <div className="rounded-xl border border-border bg-surface p-5 sm:p-8 space-y-6">
        <header className="space-y-1.5 border-b border-border pb-5">
          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            Upload Study Resource
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            New uploads are published immediately as{" "}
            <span className="font-medium text-ink">Unverified</span> so
            classmates can use them right away. A Moderator or Admin can then
            mark them as <span className="font-medium text-ink">Verified</span>.
          </p>
        </header>

        {duplicate ? (
          <Banner
            tone="warning"
            title="This file is already in the archive"
            role="alert"
            action={
              <Link
                to={`/resources/${duplicate.id}`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-unverified-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-subtle"
              >
                <span>View existing</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              </Link>
            }
          >
            <p>
              An identical copy is already uploaded as{" "}
              <Link
                to={`/resources/${duplicate.id}`}
                className="font-medium text-ink underline hover:text-accent"
              >
                {duplicate.title}
              </Link>
              {duplicate.course?.code ? (
                <span className="ml-1 font-mono text-xs tabular-nums">
                  ({duplicate.course.code})
                </span>
              ) : null}
              .
            </p>
          </Banner>
        ) : null}

        {error ? (
          <Banner tone="error" role="alert">
            <p>{error}</p>
          </Banner>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-5">
          <FormField
            label="Resource file"
            htmlFor={fileInputId}
            hint="PDF, Word (.doc, .docx), PowerPoint (.ppt, .pptx), or image scan (JPEG, PNG, WebP). Maximum 10 MB."
            error={fileError}
            required
          >
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={[
                "rounded-lg border border-dashed p-5 transition-colors",
                dragActive
                  ? "border-accent bg-accent-soft"
                  : fileError
                    ? "border-danger bg-danger-soft/30"
                    : "border-border-strong bg-subtle/50 hover:bg-subtle",
              ].join(" ")}
            >
              <input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                accept={FILE_ACCEPT_ATTR}
                onChange={handleFileChange}
                className="sr-only"
              />

              {file ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent">
                        <FileText className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">
                          {file.name}
                        </p>
                        <p className="font-mono text-xs text-ink-muted tabular-nums">
                          {formatFileSize(file.size)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-11 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-subtle cursor-pointer sm:min-h-9"
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          selectFile(null);
                          if (fileInputRef.current) {
                            fileInputRef.current.value = "";
                          }
                        }}
                        aria-label="Remove selected file"
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer sm:h-9 sm:w-9"
                      >
                        <X className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <p className="text-xs text-ink-muted">
                      Optional: pre-fill editable fields from this file.
                    </p>
                    <button
                      type="button"
                      disabled={suggesting}
                      onClick={() => void handleSuggestFromFile()}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer sm:min-h-9"
                    >
                      <ScanText
                        className="h-3.5 w-3.5 shrink-0 text-accent"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                      <span>
                        {suggesting
                          ? "Reading file..."
                          : "Suggest details from file"}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <label
                  htmlFor={fileInputId}
                  className="flex cursor-pointer flex-col items-center gap-2 text-center"
                >
                  <UploadCloud
                    className="h-6 w-6 text-ink-secondary"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-medium text-ink">
                    Choose a file or drag it here
                  </span>
                  <span className="text-xs text-ink-muted">
                    Duplicates are detected automatically before uploading
                  </span>
                </label>
              )}
            </div>
          </FormField>

          {suggestNotice ? (
            <Banner tone={suggestNotice.tone} role="status">
              <p>{suggestNotice.message}</p>
            </Banner>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Course"
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setError(null);
              }}
              disabled={coursesLoading}
              hint={
                coursesError
                  ? "Could not load Courses. Refresh the page and try again."
                  : undefined
              }
              required
            >
              <option value="">
                {coursesLoading ? "Loading Courses..." : "Select a Course"}
              </option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code} — {course.title}
                </option>
              ))}
            </SelectField>

            <SelectField
              label="Resource type"
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value as ResourceType)}
              required
            >
              <option value="past_exam">Past exam</option>
              <option value="notes">Notes</option>
              <option value="slides">Slides</option>
              <option value="other">Other</option>
            </SelectField>
          </div>

          <TextField
            label="Title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
            placeholder="e.g. Midterm Exam with Solutions"
            required
          />

          <TextAreaField
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            hint="Briefly note what topics or chapters are covered."
            rows={3}
            optional
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Academic year"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="2024/25"
              hint="YYYY or YYYY/YY"
              className="font-mono tabular-nums"
              optional
            />

            <SelectField
              label="Semester"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              optional
            >
              <option value="">Not specified</option>
              <option value="semester_1">Semester 1</option>
              <option value="semester_2">Semester 2</option>
              <option value="summer">Summer</option>
            </SelectField>

            {resourceType === "past_exam" ? (
              <SelectField
                label="Exam type"
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
                hint="Helps fill missing exam slots."
                optional
              >
                <option value="">Not specified</option>
                <option value="midterm">Midterm</option>
                <option value="final">Final</option>
                <option value="quiz">Quiz</option>
                <option value="assignment">Assignment</option>
                <option value="other">Other</option>
              </SelectField>
            ) : (
              <SelectField
                label="Exam type"
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
                optional
              >
                <option value="">Not applicable</option>
                <option value="midterm">Midterm</option>
                <option value="final">Final</option>
                <option value="quiz">Quiz</option>
                <option value="assignment">Assignment</option>
                <option value="other">Other</option>
              </SelectField>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Teacher name"
              value={teacherName}
              onChange={(e) => setTeacherName(e.target.value)}
              hint="Metadata only for filtering by instructor."
              maxLength={120}
              optional
            />

            <TextField
              label="Tags"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="recursion, trees, midterm"
              hint="Comma-separated, up to 5 tags."
              optional
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={privacyInputId}
              className={[
                "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed text-ink transition-colors",
                privacyError
                  ? "border-danger bg-danger-soft/30"
                  : "border-border bg-subtle/40 hover:bg-subtle",
              ].join(" ")}
            >
              <input
                id={privacyInputId}
                type="checkbox"
                checked={privacyConfirmed}
                aria-invalid={Boolean(privacyError)}
                aria-describedby={
                  privacyError ? `${privacyInputId}-error` : undefined
                }
                onChange={(e) => {
                  setPrivacyConfirmed(e.target.checked);
                  if (e.target.checked) {
                    setPrivacyError(null);
                    setSuggestNotice((prev) =>
                      prev?.message.includes("privacy confirmation checkbox")
                        ? null
                        : prev
                    );
                  }
                }}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-border-strong accent-accent cursor-pointer"
              />
              <span>
                I confirm this file contains no personal data (names, emails, or
                student IDs).
              </span>
            </label>
            {privacyError ? (
              <p
                id={`${privacyInputId}-error`}
                role="alert"
                className="text-xs font-medium text-danger"
              >
                {privacyError}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
            <Link
              to="/courses"
              className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              Cancel
            </Link>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Uploading..." : "Upload Study Resource"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default UploadResourcePage;
