import { CheckCircle2 } from "lucide-react";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import {
  Banner,
  Button,
  PasswordField,
  SelectField,
  TextAreaField,
  TextField,
} from "../components/ui";
import type { ApiEnvelope, Department } from "../types/api";

const currentYear = new Date().getFullYear();

const AlumniRequestPage = () => {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentsError, setDepartmentsError] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    graduationYear: "",
    departmentId: "",
    note: "",
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadDepartments() {
      try {
        const res = await apiClient<ApiEnvelope<Department[]> | { data?: Department[] }>(
          "/departments",
          { suppressSlowBanner: true }
        );
        if (!cancelled) {
          setDepartments(res.data ?? []);
        }
      } catch {
        if (!cancelled) {
          setDepartmentsError(true);
        }
      }
    }

    void loadDepartments();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    setError(null);
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const parsedYear = Number.parseInt(formData.graduationYear.trim(), 10);
    if (
      Number.isNaN(parsedYear) ||
      parsedYear < 1950 ||
      parsedYear > currentYear + 1
    ) {
      setError(`Enter a valid graduation year between 1950 and ${currentYear + 1}.`);
      return;
    }

    const payload: Record<string, string | number> = {
      name: formData.name.trim(),
      email: formData.email.trim(),
      password: formData.password,
      graduationYear: parsedYear,
    };

    if (formData.departmentId) {
      payload.departmentId = formData.departmentId;
    }

    const trimmedNote = formData.note.trim();
    if (trimmedNote) {
      payload.note = trimmedNote;
    }

    setSubmitting(true);
    try {
      await apiClient("/alumni-requests", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not submit your Alumni Request."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="mx-auto w-full max-w-md py-4 sm:py-8">
        <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="mt-1 h-5 w-5 shrink-0 text-verified"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <div className="space-y-2">
              <h1 className="font-serif text-2xl font-medium tracking-tight text-ink">
                Alumni Request received
              </h1>
              <p className="text-sm leading-relaxed text-ink-secondary">
                Your application is now awaiting review by an{" "}
                <span className="font-medium text-ink">Admin</span> or{" "}
                <span className="font-medium text-ink">Moderator</span>. Once
                approved, your Alumnus account gains Student write permissions
                to upload Study Resources, leave Resource Ratings, and submit
                Reports.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-subtle px-4 py-3 text-xs leading-relaxed text-ink-secondary">
            You can browse Courses and download public Study Resources immediately
            while your request is pending.
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              to="/courses"
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              Browse archive
            </Link>
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              Log in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-lg py-4 sm:py-8">
      <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
        <div className="mb-6 space-y-1.5">
          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            Request Alumnus access
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Graduates without an active university email can submit an Alumni
            Request. An Admin or Moderator will review your details and approve
            write access.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <Banner tone="error" role="alert">
              <p>{error}</p>
            </Banner>
          ) : null}

          <TextField
            label="Full name"
            name="name"
            type="text"
            value={formData.name}
            onChange={handleChange}
            autoComplete="name"
            enterKeyHint="next"
            required
          />

          <TextField
            label="Personal email"
            name="email"
            type="email"
            value={formData.email}
            onChange={handleChange}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            required
          />

          <PasswordField
            label="Password"
            name="password"
            value={formData.password}
            onChange={handleChange}
            hint="At least 8 characters."
            minLength={8}
            autoComplete="new-password"
            enterKeyHint="next"
            required
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Graduation year"
              name="graduationYear"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              value={formData.graduationYear}
              onChange={(e) => {
                setError(null);
                const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                setFormData((prev) => ({ ...prev, graduationYear: digits }));
              }}
              hint={`Example: ${currentYear - 1}`}
              className="font-mono tabular-nums"
              enterKeyHint="next"
              required
            />

            <SelectField
              label="Department"
              name="departmentId"
              value={formData.departmentId}
              onChange={handleChange}
              optional
              hint={
                departmentsError
                  ? "Departments could not be loaded. You may still submit without selecting one."
                  : "Optional if unsure."
              }
            >
              <option value="">Select a Department</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </SelectField>
          </div>

          <TextAreaField
            label="Verification note"
            name="note"
            value={formData.note}
            onChange={handleChange}
            hint="Share brief context (for example, your cohort or thesis topic) to help a Moderator confirm your graduation."
            rows={3}
            maxLength={1000}
            optional
          />

          <Button
            type="submit"
            fullWidth
            disabled={submitting}
            className="mt-2"
          >
            {submitting ? "Submitting request..." : "Submit Alumni Request"}
          </Button>
        </form>

        <p className="mt-6 border-t border-border pt-5 text-sm text-ink-secondary">
          Still have an active university email?{" "}
          <Link
            to="/signup"
            className="font-medium text-accent hover:text-accent-hover hover:underline"
          >
            Sign up as a Student
          </Link>
        </p>
      </div>
    </div>
  );
};

export default AlumniRequestPage;
