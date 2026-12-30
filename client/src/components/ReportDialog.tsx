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
import { Banner, Button, SelectField, TextAreaField } from "./ui";

const REPORT_REASONS = [
  "Wrong course or metadata",
  "Corrupted or unreadable file",
  "Duplicate file",
  "Inappropriate or personal data",
  "Copyright or department objection",
  "Other",
] as const;

export interface ReportDialogProps {
  open: boolean;
  onClose: () => void;
  resourceId: string;
  resourceTitle: string;
  onSubmitted?: () => void;
}

export function ReportDialog({
  open,
  onClose,
  resourceId,
  resourceTitle,
  onSubmitted,
}: ReportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [reason, setReason] = useState<string>(REPORT_REASONS[0]);
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setError(null);
      setSubmitted(false);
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
  }, [open]);

  const handleClose = () => {
    setError(null);
    onClose();
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      handleClose();
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await apiClient(`/resources/${encodeURIComponent(resourceId)}/reports`, {
        method: "POST",
        body: JSON.stringify({
          reason,
          details: details.trim() || null,
        }),
      });
      setSubmitted(true);
      setDetails("");
      setReason(REPORT_REASONS[0]);
      onSubmitted?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not submit your Report. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl border border-border bg-surface p-0 text-ink shadow-lg backdrop:bg-ink/35"
    >
      <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="font-serif text-xl font-medium text-ink">
            Report Study Resource
          </h2>
          <p className="truncate text-xs text-ink-muted">{resourceTitle}</p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close report dialog"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-subtle hover:text-ink cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      <div className="px-5 py-5 sm:px-6">
        {submitted ? (
          <div className="space-y-4">
            <Banner tone="success" title="Report submitted">
              <p>
                Thank you. A Moderator or Admin will review this Study Resource
                shortly.
              </p>
            </Banner>
            <div className="flex justify-end">
              <Button type="button" onClick={handleClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <Banner tone="error">
                <p>{error}</p>
              </Banner>
            ) : null}

            <SelectField
              label="Reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              required
            >
              {REPORT_REASONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectField>

            <TextAreaField
              label="Details"
              value={details}
              onChange={(e) => {
                setDetails(e.target.value);
                setError(null);
              }}
              hint="Include specifics such as the correct course code, page issue, or link to a duplicate."
              rows={3}
              maxLength={1000}
              optional
            />

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={handleClose}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Submitting..." : "Submit Report"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}

export default ReportDialog;
