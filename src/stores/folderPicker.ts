import { create } from "zustand";

export interface FolderPickerRequest {
  title: string;
  /** Where it starts; the home folder when `null`. */
  start: string | null;
  /** Files can be chosen, not folders. */
  files: boolean;
  done: (path: string | null) => void;
}

interface FolderPickerState {
  request: FolderPickerRequest | null;
  /** Shows the picker; `null` when the user cancels. */
  ask: (
    title: string,
    start: string | null,
    files: boolean,
  ) => Promise<string | null>;
  answer: (path: string | null) => void;
}

/** The interface's own folder picker, where there is no dialog of the system. */
export const useFolderPicker = create<FolderPickerState>((set, get) => ({
  request: null,
  ask: (title, start, files) =>
    new Promise((done) => {
      get().request?.done(null);
      set({ request: { title, start, files, done } });
    }),
  answer: (path) => {
    const { request } = get();
    set({ request: null });
    request?.done(path);
  },
}));
