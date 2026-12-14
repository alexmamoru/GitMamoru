import { create } from "zustand";

import type { TaskSnapshot } from "../types/generated/TaskSnapshot";

interface TasksState {
  /** Tasks that are still running, by id. */
  running: Record<number, TaskSnapshot | undefined>;
  /** Records an update; finished tasks leave the list. */
  apply: (task: TaskSnapshot) => void;
}

export const useTasks = create<TasksState>((set) => ({
  running: {},
  apply: (task) => {
    set((state) => {
      const others = Object.entries(state.running).filter(
        ([id]) => id !== String(task.id),
      );
      return {
        running: Object.fromEntries(
          task.state === "running" ? [...others, [task.id, task]] : others,
        ),
      };
    });
  },
}));
