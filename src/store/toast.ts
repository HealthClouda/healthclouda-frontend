import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  /** Order of arrival, so a panel can clear only the errors raised while it was open. */
  seq?: number;
  /** When it appeared (ms), so moving on never clears one nobody has read. */
  at?: number;
}

interface ToastStore {
  toasts: ToastItem[];
  seq: number;
  add: (message: string, type?: ToastType) => void;
  remove: (id: string) => void;
  /** Remove error toasts that arrived after `seq` (SlidePanel calls this on close). */
  clearErrorsSince: (seq: number) => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  seq: 0,
  add(message, type = 'info') {
    const id = crypto.randomUUID();
    // Errors stay until dismissed (WCAG 2.2.1, Toaster.tsx), so a repeat used
    // to stack beside its twin (w5-b6). A repeat replaces it instead.
    set((s) => ({
      seq: s.seq + 1,
      toasts: [
        ...s.toasts.filter((t) => !(t.message === message && t.type === type)),
        { id, message, type, seq: s.seq + 1, at: Date.now() },
      ],
    }));
  },
  remove(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  clearErrorsSince(seq) {
    set((s) => ({ toasts: s.toasts.filter((t) => !(t.type === 'error' && (t.seq ?? 0) > seq)) }));
  },
}));

const UNREAD_MS = 3000;

/** The person has moved on (another dialog, panel or page): earlier errors are
 *  stale. One that only just appeared stays, as it has not been read yet.
 *  Not on a success: something else saving must not hide a failure. */
export function clearErrorToasts() {
  const readBefore = Date.now() - UNREAD_MS;
  useToastStore.setState((s) => ({
    toasts: s.toasts.filter((t) => t.type !== 'error' || (t.at ?? 0) > readBefore),
  }));
}

/** Sign-out: the next page shares this list, so it starts empty. */
export const clearAllToasts = () => useToastStore.setState({ toasts: [] });

// Convenience hook — use this everywhere instead of importing the store directly
export function useToast() {
  const add = useToastStore((s) => s.add);
  return {
    toast: {
      success: (msg: string) => add(msg, 'success'),
      error: (msg: string) => add(msg, 'error'),
      info: (msg: string) => add(msg, 'info'),
      warning: (msg: string) => add(msg, 'warning'),
    },
  };
}
