import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Banner, Button, PasswordField, TextField } from "../components/ui";
import { useAuth } from "../context/AuthContext";

const LoginPage = () => {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [formData, setFormData] = useState({ email: "", password: "" });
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
      const signedInUser = await login(formData.email.trim(), formData.password);
      if (!signedInUser.emailVerifiedAt && !signedInUser.isAlumnus) {
        navigate("/verify-email");
      } else {
        navigate("/courses");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md py-4 sm:py-8">
      <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
        <div className="mb-6 space-y-1.5">
          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            Log in to CampArc
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Sign in with your university email or approved Alumnus account.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <Banner tone="error" role="alert">
              <p>{error}</p>
            </Banner>
          ) : null}

          <TextField
            label="Email"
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
            autoComplete="current-password"
            enterKeyHint="done"
            required
          />

          <Button
            type="submit"
            fullWidth
            disabled={submitting}
            className="mt-2"
          >
            {submitting ? "Logging in..." : "Log in"}
          </Button>
        </form>

        <div className="mt-6 space-y-2 border-t border-border pt-5 text-sm text-ink-secondary">
          <p>
            New student?{" "}
            <Link
              to="/signup"
              className="font-medium text-accent hover:text-accent-hover hover:underline"
            >
              Create an account
            </Link>
          </p>
          <p>
            Graduated without a university email?{" "}
            <Link
              to="/alumni"
              className="font-medium text-accent hover:text-accent-hover hover:underline"
            >
              Submit an Alumni Request
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
