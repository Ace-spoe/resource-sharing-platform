import { forwardRef, type ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-white border border-transparent hover:bg-accent-hover active:bg-accent-hover",
  secondary:
    "bg-surface text-ink border border-border-strong hover:bg-subtle active:bg-subtle",
  ghost:
    "bg-transparent text-ink-secondary border border-transparent hover:bg-subtle hover:text-ink",
  danger:
    "bg-danger text-white border border-transparent hover:bg-danger-hover active:bg-danger-hover",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-10 sm:min-h-9 px-3 py-1.5 text-sm gap-1.5",
  md: "min-h-11 px-4 py-2 text-sm gap-2",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      size = "md",
      fullWidth = false,
      type = "button",
      className = "",
      disabled,
      children,
      ...rest
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        className={[
          "inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap",
          "transition-colors duration-150 ease-out",
          "disabled:cursor-not-allowed disabled:opacity-55",
          "cursor-pointer",
          variantClasses[variant],
          sizeClasses[size],
          fullWidth ? "w-full" : "",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...rest}
      >
        {children}
      </button>
    );
  }
);

export default Button;
