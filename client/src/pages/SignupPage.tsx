import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Banner, Button, PasswordField, TextField } from "../components/ui";
import { useAuth } from "../context/AuthContext";

const SignupPage = () => {
  const { signup } = useAuth();
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    backupEmail: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await signup(
        formData.name.trim(),
        formData.email.trim(),
        formData.password,
        formData.backupEmail.trim() || undefined
      );
      navigate("/verify-email");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create your account."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md py-4 sm:py-8">
      <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
        <div className="mb-6 space-y-1.5">
          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            Create student account
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Register with your active university email to upload Study Resources,
            leave Resource Ratings, and submit Reports.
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
            label="University email"
            name="email"
            type="email"
            value={formData.email}
            onChange={handleChange}
            hint="Use your official university email domain. We will send a 6-digit verification code."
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

          <TextField
            label="Personal backup email"
            name="backupEmail"
            type="email"
            value={formData.backupEmail}
            onChange={handleChange}
            hint="Used if your university mailbox expires or rejects messages."
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            optional
          />

          <Button
            type="submit"
            fullWidth
            disabled={submitting}
            className="mt-2"
          >
            {submitting ? "Creating account..." : "Create account"}
          </Button>
        </form>

        <div className="mt-6 space-y-2 border-t border-border pt-5 text-sm text-ink-secondary">
          <p>
            Already have an account?{" "}
            <Link
              to="/login"
              className="font-medium text-accent hover:text-accent-hover hover:underline"
            >
              Log in
            </Link>
          </p>
          <p>
            No active university email?{" "}
            <Link
              to="/alumni"
              className="font-medium text-accent hover:text-accent-hover hover:underline"
            >
              Request Alumnus access
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default SignupPage;
