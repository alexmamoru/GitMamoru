import type { ButtonHTMLAttributes, ReactNode } from "react";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title"> {
  /** Accessible name, also shown as the tooltip. */
  label: string;
  pressed?: boolean;
  children: ReactNode;
}

export function IconButton({ label, pressed, className = "", type = "button", children, ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded text-muted transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:text-accent ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
