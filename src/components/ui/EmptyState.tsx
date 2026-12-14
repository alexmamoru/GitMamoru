import type { ReactNode } from "react";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <h2 className="text-base font-semibold text-fg">{title}</h2>
      {description ? <p className="max-w-lg text-balance text-muted">{description}</p> : null}
      {action}
    </div>
  );
}
