import { AlertCircle, Eye, EyeOff } from "lucide-react";
import {
  forwardRef,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

interface BaseFieldProps {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function getFieldDescribedBy(
  fieldId: string,
  hint?: ReactNode,
  error?: string | null
): string | undefined {
  const ids: string[] = [];
  if (hint) ids.push(`${fieldId}-hint`);
  if (error) ids.push(`${fieldId}-error`);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export const controlBaseClasses =
  "block w-full min-h-11 rounded-lg border bg-surface px-3 py-2.5 text-base text-ink placeholder:text-ink-muted transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted";

export function controlStateClasses(hasError?: boolean): string {
  return hasError
    ? "border-danger bg-danger-soft/30"
    : "border-border-strong hover:border-ink-muted";
}

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  optional = false,
  required = false,
  children,
  className = "",
}: BaseFieldProps) {
  return (
    <div className={["flex flex-col gap-1.5", className].filter(Boolean).join(" ")}>
      <div className="flex items-baseline justify-between gap-2">
        <label
          htmlFor={htmlFor}
          className="text-sm font-medium text-ink"
        >
          {label}
          {required ? (
            <span className="ml-0.5 text-danger" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
        {optional ? (
          <span className="text-xs text-ink-muted">Optional</span>
        ) : null}
      </div>

      {/* Hints sit above the control so autocomplete popovers and mobile keyboards do not cover them */}
      {hint ? (
        <p id={`${htmlFor}-hint`} className="text-xs leading-relaxed text-ink-muted">
          {hint}
        </p>
      ) : null}

      {children}

      {error ? (
        <p
          id={`${htmlFor}-error`}
          role="alert"
          className="flex items-start gap-1.5 text-xs leading-relaxed text-danger"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  fieldClassName?: string;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(
  function TextField(
    {
      label,
      hint,
      error,
      optional,
      required,
      id,
      className = "",
      fieldClassName,
      ...rest
    },
    ref
  ) {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const describedBy = getFieldDescribedBy(fieldId, hint, error);

    return (
      <FormField
        label={label}
        htmlFor={fieldId}
        hint={hint}
        error={error}
        optional={optional}
        required={required}
        className={fieldClassName}
      >
        <input
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={[
            controlBaseClasses,
            controlStateClasses(Boolean(error)),
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          {...rest}
        />
      </FormField>
    );
  }
);

export interface PasswordFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  fieldClassName?: string;
}

export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(
  function PasswordField(
    {
      label,
      hint,
      error,
      optional,
      required,
      id,
      className = "",
      fieldClassName,
      ...rest
    },
    ref
  ) {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const [visible, setVisible] = useState(false);
    const describedBy = getFieldDescribedBy(fieldId, hint, error);

    return (
      <FormField
        label={label}
        htmlFor={fieldId}
        hint={hint}
        error={error}
        optional={optional}
        required={required}
        className={fieldClassName}
      >
        <div className="relative">
          <input
            ref={ref}
            id={fieldId}
            type={visible ? "text" : "password"}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={[
              controlBaseClasses,
              controlStateClasses(Boolean(error)),
              "pr-11",
              className,
            ]
              .filter(Boolean)
              .join(" ")}
            {...rest}
          />
          <button
            type="button"
            onClick={() => setVisible((prev) => !prev)}
            aria-pressed={visible}
            aria-label={visible ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-ink-muted transition-colors hover:text-ink cursor-pointer"
          >
            {visible ? (
              <EyeOff className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>
        </div>
      </FormField>
    );
  }
);

export interface SelectFieldProps
  extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  fieldClassName?: string;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(
  function SelectField(
    {
      label,
      hint,
      error,
      optional,
      required,
      id,
      className = "",
      fieldClassName,
      children,
      ...rest
    },
    ref
  ) {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const describedBy = getFieldDescribedBy(fieldId, hint, error);

    return (
      <FormField
        label={label}
        htmlFor={fieldId}
        hint={hint}
        error={error}
        optional={optional}
        required={required}
        className={fieldClassName}
      >
        <select
          ref={ref}
          id={fieldId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={[
            controlBaseClasses,
            controlStateClasses(Boolean(error)),
            "h-11 appearance-none cursor-pointer pr-10",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          {...rest}
        >
          {children}
        </select>
      </FormField>
    );
  }
);

export interface TextAreaFieldProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  fieldClassName?: string;
}

export const TextAreaField = forwardRef<
  HTMLTextAreaElement,
  TextAreaFieldProps
>(function TextAreaField(
  {
    label,
    hint,
    error,
    optional,
    required,
    id,
    className = "",
    fieldClassName,
    rows = 3,
    ...rest
  },
  ref
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const describedBy = getFieldDescribedBy(fieldId, hint, error);

  return (
    <FormField
      label={label}
      htmlFor={fieldId}
      hint={hint}
      error={error}
      optional={optional}
      required={required}
      className={fieldClassName}
    >
      <textarea
        ref={ref}
        id={fieldId}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={[
          controlBaseClasses,
          controlStateClasses(Boolean(error)),
          "min-h-24 resize-y",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...rest}
      />
    </FormField>
  );
});
