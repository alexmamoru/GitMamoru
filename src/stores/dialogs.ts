import { create } from "zustand";

interface DialogsState<T> {
  dialogs: Record<string, T | undefined>;
  open: (path: string, dialog: T) => void;
  close: (path: string) => void;
}

/** A store with the dialog of one kind each repository shows, if any. */
export function createDialogs<T>() {
  return create<DialogsState<T>>((set) => ({
    dialogs: {},
    open: (path, dialog) => {
      set((state) => ({ dialogs: { ...state.dialogs, [path]: dialog } }));
    },
    close: (path) => {
      set((state) => ({ dialogs: { ...state.dialogs, [path]: undefined } }));
    },
  }));
}
