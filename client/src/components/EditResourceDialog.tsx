import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { apiClient } from "../api/client";
import type {
  ApiEnvelope,
  ExamType,
  ResourceType,
  Semester,
  StudyResource,
  TagItem,
} from "../types/api";
import { Banner, Button, SelectField, TextAreaField, TextField } from "./ui";

export interface EditableResource extends StudyResource {
  originalFilename?: string | null;
  avgRating?: number | null;
  uploader?: { id: string; name: string | null } | null;
  verifiedBy?: { id: string; name: string | null } | null;
  takenDownBy?: { id: string; name: string | null } | null;
  takenDownAt?: string | null;
}

export interface EditResourceDialogProps {
  open: boolean;
  onClose: () => void;
  resource: EditableResource;
  onSaved: (updated: EditableResource) => void;
}

function normalizeTagsToString(tags?: Array<TagItem | string>): string {
  if (!tags || tags.length === 0) return "";
  return tags
    .map((item) => (typeof item === "string" ? item : item.name))
    .filter(Boolean)
    .join(", ");
}

function parseTagInput(raw: string): string[] {
  const parts = raw
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(parts)];
}

export function EditResourceDialog({
  open,
  onClose,
  resource,
  onSaved,
}: EditResourceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [title, setTitle] = useState(resource.title);
  const [description, setDescription] = useState(resource.description ?? "");
  const [resourceType, setResourceType] = useState<ResourceType>(
    resource.resourceType
  );
  const [academicYear, setAcademicYear] = useState(resource.academicYear ?? "");
  const [semester, setSemester] = useState<string>(resource.semester ?? "");
  const [examType, setExamType] = useState<string>(resource.examType ?? "");
  const [teacherName, setTeacherName] = useState(resource.teacherName ?? "");
  const [tagsText, setTagsText] = useState(normalizeTagsToString(resource.tags));

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setTitle(resource.title);
      setDescription(resource.description ?? "");
      setResourceType(resource.resourceType);
      setAcademicYear(resource.academicYear ?? "");
      setSemester(resource.semester ?? "");
      setExamType(resource.examType ?? "");
      setTeacherName(resource.teacherName ?? "");
      setTagsText(normalizeTagsToString(resource.tags));
      setError(null);

      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [open, resource]);

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Title is required.");
      return;
    }

    const parsedTags = parseTagInput(tagsText);
    if (parsedTags.length > 5) {
      setError("A Study Resource can have at most 5 tags.");
      return;
    }
    if (parsedTags.some((tag) => tag.length > 30)) {
      setError("Each tag must be 30 characters or fewer.");
      return;
    }

    const payload: {
      title: string;
      description: string | null;
      resourceType: ResourceType;
      academicYear: string | null;
      semester: Semester | null;
      examType: ExamType | null;
      teacherName: string | null;
      tags: string[];
    } = {
      title: trimmedTitle,
      description: description.trim() || null,
      resourceType,
      academicYear: academicYear.trim() || null,
      semester: (semester || null) as Semester | null,
      examType: (examType || null) as ExamType | null,
      teacherName: teacherName.trim() || null,
      tags: parsedTags,
    };

    setSaving(true);
    try {
      const res = await apiClient<ApiEnvelope<EditableResource>>(
        `/resources/${encodeURIComponent(resource.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      );
      onSaved(res.data);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update Study Resource metadata."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-xl border border-border bg-surface p-0 text-ink shadow-lg backdrop:bg-ink/35"
    >
      <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
        <div className="space-y-0.5">
          <h2 id={titleId} className="font-serif text-xl font-medium text-ink">
            Edit metadata
          </h2>
          <p className="text-xs text-ink-muted">
            Update details for this Study Resource without re-uploading the file.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close edit dialog"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-subtle hover:text-ink cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5 sm:px-6">
        {error ? (
          <Banner tone="error">
            <p>{error}</p>
          </Banner>
        ) : null}

        <TextField
          label="Title"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setError(null);
          }}
          required
        />

        <div className="grid gap-4 sm:grid-cols-2">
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

          <TextField
            label="Academic year"
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            placeholder="2024/25"
            hint="Use YYYY or YYYY/YY format."
            className="font-mono tabular-nums"
            optional
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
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

          <SelectField
            label="Exam type"
            value={examType}
            onChange={(e) => setExamType(e.target.value)}
            optional
          >
            <option value="">Not specified</option>
            <option value="midterm">Midterm</option>
            <option value="final">Final</option>
            <option value="quiz">Quiz</option>
            <option value="assignment">Assignment</option>
            <option value="other">Other</option>
          </SelectField>
        </div>

        <TextField
          label="Teacher"
          value={teacherName}
          onChange={(e) => setTeacherName(e.target.value)}
          hint="Metadata only for filtering."
          maxLength={120}
          optional
        />

        <TextField
          label="Tags"
          value={tagsText}
          onChange={(e) => setTagsText(e.target.value)}
          hint="Comma-separated, up to 5 tags (30 characters max each)."
          optional
        />

        <TextAreaField
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          optional
        />

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export default EditResourceDialog;
