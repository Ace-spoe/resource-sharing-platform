import { CheckCircle2, Mail } from "lucide-react";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Banner, Button, TextField } from "../components/ui";
import { useAuth } from "../context/AuthContext";

const RESEND_COOLDOWN_SECONDS = 60;

const VerifyEmailPage = () => {
  const { user, loading, isVerified, verifyEmail, resendVerification } =
    useAuth();

  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    tone: "success" | "warning";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;

    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [cooldown]);

  const handleCodeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 6);
    setCode(digitsOnly);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setStatusNotice(null);

    if (code.length !== 6) {
      setError("Enter all 6 digits from your verification email.");
      return;
    }

    setSubmitting(true);
    try {
      await verifyEmail(code);
      setStatusNotice({
        tone: "success",
        message: "Email verified. You can now upload, rate, and report.",
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "That code could not be verified. Check the digits and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;

    setResending(true);
    setError(null);
    setStatusNotice(null);
    try {
      const result = await resendVerification();
      setCooldown(RESEND_COOLDOWN_SECONDS);
      if (result.emailSent) {
        setStatusNotice({
          tone: "success",
          message:
            result.message ??
            "A fresh 6-digit verification code has been sent to your inbox.",
        });
      } else {
        setStatusNotice({
          tone: "warning",
          message:
            result.message ??
            "A new verification code was generated, but we could not deliver the email right now. Please try again shortly or ask an Admin for manual verification.",
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not resend verification code. Wait a moment and try again."
      );
    } finally {
      setResending(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-md py-8">
        <div className="rounded-xl border border-border bg-surface p-6 text-sm text-ink-secondary">
          Checking account status...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-md py-4 sm:py-8">
        <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-5">
          <div className="space-y-1.5">
            <h1 className="font-serif text-2xl font-medium tracking-tight text-ink">
              Verify your email
            </h1>
            <p className="text-sm leading-relaxed text-ink-secondary">
              Log in first to enter your 6-digit verification code or request a
              new one.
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
              Create account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isVerified) {
    return (
      <div className="mx-auto w-full max-w-md py-4 sm:py-8">
        <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="mt-1 h-5 w-5 shrink-0 text-verified"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <div className="space-y-1.5">
              <h1 className="font-serif text-2xl font-medium tracking-tight text-ink">
                Email verified
              </h1>
              <p className="text-sm leading-relaxed text-ink-secondary">
                Your account <span className="font-medium text-ink">{user.email}</span>{" "}
                is verified. You can upload Study Resources, leave Resource
                Ratings, and submit Reports.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              to="/courses"
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              Browse archive
            </Link>
            <Link
              to="/upload"
              className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              Upload resource
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md py-4 sm:py-8">
      <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
        <div className="mb-6 space-y-2">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-accent-border bg-accent-soft text-accent">
            <Mail className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <h1 className="font-serif text-2xl font-medium tracking-tight text-ink sm:text-3xl">
            Enter verification code
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            We sent a 6-digit code to{" "}
            <span className="font-medium text-ink">{user.email}</span>. Codes
            expire after 10 minutes.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {error ? (
            <Banner tone="error" role="alert">
              <p>{error}</p>
            </Banner>
          ) : null}

          {statusNotice ? (
            <Banner
              tone={statusNotice.tone}
              role={statusNotice.tone === "warning" ? "alert" : "status"}
            >
              <p>{statusNotice.message}</p>
            </Banner>
          ) : null}

          <TextField
            label="6-digit code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={handleCodeChange}
            hint="Enter digits only. Pasting from your email works directly."
            required
            className="text-center font-mono text-xl font-medium tracking-[0.35em] tabular-nums"
          />

          <Button type="submit" fullWidth disabled={submitting}>
            {submitting ? "Verifying..." : "Verify email"}
          </Button>
        </form>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-5 text-sm">
          <span className="text-ink-secondary">Did not receive a code?</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleResend}
            disabled={resending || cooldown > 0}
          >
            {resending
              ? "Sending..."
              : cooldown > 0
                ? `Resend in ${cooldown}s`
                : "Resend code"}
          </Button>
        </div>

        <div className="mt-5 rounded-lg border border-border bg-subtle px-4 py-3 text-xs leading-relaxed text-ink-secondary">
          University mail servers occasionally delay or drop automated emails.
          Check your spam folder first. If the code never arrives, contact a{" "}
          <span className="font-medium text-ink">CampArc Admin</span> for manual
          account verification while continuing to browse and download public
          Study Resources.
        </div>
      </div>
    </div>
  );
};

export default VerifyEmailPage;
