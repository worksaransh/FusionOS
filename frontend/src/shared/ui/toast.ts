import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
  action?: ToastAction;
  /** ms before auto-dismiss; 0 keeps it until dismissed. */
  duration: number;
}

interface ToastState {
  toasts: ToastItem[];
  push: (t: Omit<ToastItem, 'id'>) => number;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (t) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

type Options = { description?: string; action?: ToastAction; duration?: number };

function show(tone: ToastTone, title: string, opts: Options = {}) {
  return useToastStore.getState().push({ tone, title, description: opts.description, action: opts.action, duration: opts.duration ?? (tone === 'error' ? 7000 : 4500) });
}

/** Fire-and-forget notifications: toast.success('Saved'), toast.error('Could not save', { description }). */
export const toast = {
  success: (title: string, opts?: Options) => show('success', title, opts),
  error: (title: string, opts?: Options) => show('error', title, opts),
  info: (title: string, opts?: Options) => show('info', title, opts),
  warning: (title: string, opts?: Options) => show('warning', title, opts),
  dismiss: (id: number) => useToastStore.getState().dismiss(id),
};
