import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-contrast hover:brightness-110",
  ghost: "text-fg hover:bg-raised",
  danger: "border border-danger text-danger hover:bg-danger/15",
};

export function Button({ variant = "ghost", className = "", type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}
