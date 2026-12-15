import {
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
} from "react";

interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
  /** Buttons; the submit button needs `type="submit"`. */
  footer: ReactNode;
  /** Text shown above the buttons when the last attempt failed. */
  error?: ReactNode;
  /** A wider dialog, for lists. */
  wide?: boolean;
}

/** Modal form dialog. Escape and clicking the backdrop close it. */
export function Dialog({
  open,
  title,
  onClose,
  onSubmit,
  children,
  footer,
  error,
  wide,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`m-auto ${wide ? "w-[56rem]" : "w-[34rem]"} max-w-[92vw] rounded-lg border border-subtle bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/40`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target !== ref.current) return;
        // Notices show above dialogs but cannot be clicked while one is open;
        // a click on them must not close the dialog and lose what was typed.
        const toasts = document
          .querySelector("[data-toasts]")
          ?.getBoundingClientRect();
        if (
          toasts &&
          event.clientX >= toasts.left &&
          event.clientX <= toasts.right &&
          event.clientY >= toasts.top &&
          event.clientY <= toasts.bottom
        )
          return;
        onClose();
      }}
    >
      {open ? (
        <form onSubmit={submit} className="flex flex-col gap-4 p-5">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {children}
          {error ? (
            <div
              role="alert"
              className="select-text rounded border border-danger p-2 text-danger"
            >
              {error}
            </div>
          ) : null}
          <div className="flex justify-end gap-2">{footer}</div>
        </form>
      ) : null}
    </dialog>
  );
}
