import { type ReactNode, useId } from "react";

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  /** Message for an invalid value; marks the field invalid. */
  problem?: string | null;
  autoFocus?: boolean;
  monospace?: boolean;
  /** Control placed right of the input, e.g. a Browse button. */
  addon?: ReactNode;
}

export function TextField({ label, value, onChange, placeholder, hint, problem, autoFocus, monospace, addon }: TextFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          className={`h-8 min-w-0 flex-1 rounded border bg-raised px-2 text-fg outline-none placeholder:text-muted focus:border-accent ${problem ? "border-danger" : "border-subtle"} ${monospace ? "font-mono text-xs" : ""}`}
          value={value}
          placeholder={placeholder}
          autoFocus={autoFocus}
          spellCheck={false}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
        {addon}
      </div>
      {problem ? <p className="text-xs text-danger">{problem}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
