import { create } from "zustand";

/** Whether the terminal panel is shown, per repository tab (TERM-1). */
interface TerminalUiState {
  open: Record<string, boolean | undefined>;
  toggle: (path: string) => void;
  close: (path: string) => void;
}

export const useTerminalUi = create<TerminalUiState>((set) => ({
  open: {},
  toggle: (path) => {
    set((state) => ({ open: { ...state.open, [path]: !state.open[path] } }));
  },
  close: (path) => {
    set((state) => ({ open: { ...state.open, [path]: false } }));
  },
}));
