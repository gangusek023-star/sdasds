import { create } from 'zustand';
import type { Project } from '@/types/editor';

export const HISTORY_LIMIT = 100;
/** Changes sharing a group key merge while they arrive closer together than this. */
export const GROUP_WINDOW_MS = 500;

interface HistoryEntry {
  /** State to return to. Snapshots share unchanged parts, so each one is cheap. */
  project: Project;
  label: string;
}

interface Transaction {
  before: Project;
  label: string;
  /** Set by the first undoable edit; background updates alone must not create a step. */
  edited: boolean;
}

interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
  transaction: Transaction | null;
  group: { key: string; at: number } | null;

  record: (before: Project, label: string, groupKey?: string) => void;
  begin: (before: Project, label: string) => void;
  /** Closes the transaction as a single step, or as none if nothing was edited. */
  commit: () => void;
  /** Closes the transaction and returns the state to roll back to. */
  cancel: () => Project | null;
  undo: (current: Project) => Project | null;
  redo: (current: Project) => Project | null;
  clear: () => void;
}

/**
 * Pure bookkeeping of snapshots; it never touches the project itself.
 * UI code should use the undo, redo and transaction actions of `useProjectStore`.
 */
export const useHistoryStore = create<HistoryState>()((set, get) => ({
  past: [],
  future: [],
  transaction: null,
  group: null,

  record: (before, label, groupKey) => {
    const { transaction, group, past } = get();
    if (transaction) {
      if (!transaction.edited) set({ transaction: { ...transaction, edited: true } });
      return;
    }
    const now = Date.now();
    const nextGroup = groupKey === undefined ? null : { key: groupKey, at: now };
    if (groupKey !== undefined && group?.key === groupKey && now - group.at < GROUP_WINDOW_MS) {
      set({ group: nextGroup, future: [] });
      return;
    }
    set({
      past: [...past, { project: before, label }].slice(-HISTORY_LIMIT),
      future: [],
      group: nextGroup,
    });
  },

  begin: (before, label) => {
    if (!get().transaction) set({ transaction: { before, label, edited: false }, group: null });
  },

  commit: () => {
    const { transaction } = get();
    if (!transaction) return;
    set({ transaction: null });
    if (transaction.edited) get().record(transaction.before, transaction.label);
  },

  cancel: () => {
    const { transaction } = get();
    set({ transaction: null });
    return transaction?.before ?? null;
  },

  undo: (current) => {
    const { past, future } = get();
    const entry = past.at(-1);
    if (!entry) return null;
    set({
      past: past.slice(0, -1),
      future: [...future, { project: current, label: entry.label }],
      group: null,
    });
    return entry.project;
  },

  redo: (current) => {
    const { past, future } = get();
    const entry = future.at(-1);
    if (!entry) return null;
    set({
      past: [...past, { project: current, label: entry.label }],
      future: future.slice(0, -1),
      group: null,
    });
    return entry.project;
  },

  clear: () => set({ past: [], future: [], transaction: null, group: null }),
}));
