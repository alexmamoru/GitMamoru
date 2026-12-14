import { create } from "zustand";

import type { AskpassRequest } from "../types/generated/AskpassRequest";

interface AskpassState {
  /** Prompts waiting for the user, oldest first. Answers are never kept here. */
  queue: AskpassRequest[];
  add: (request: AskpassRequest) => void;
  remove: (id: number) => void;
}

export const useAskpass = create<AskpassState>((set) => ({
  queue: [],
  add: (request) => {
    set((state) => ({
      queue: [...state.queue.filter((r) => r.id !== request.id), request],
    }));
  },
  remove: (id) => {
    set((state) => ({ queue: state.queue.filter((r) => r.id !== id) }));
  },
}));
