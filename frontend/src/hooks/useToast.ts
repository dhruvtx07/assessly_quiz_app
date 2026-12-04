import { useState, useEffect } from "react";

export type ToastVariant = "default" | "success" | "error";

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
}

type Listener = (toasts: ToastItem[]) => void;

let nextId = 1;
let store: ToastItem[] = [];
const listeners = new Set<Listener>();
const MAX_VISIBLE_TOASTS = 3;

function emit() {
  const snapshot = [...store];
  listeners.forEach((l) => l(snapshot));
}

export const toast = {
  show(config: Omit<ToastItem, "id">) {
    const id = nextId++;
    const baseDuration = config.duration ?? 4000;
    // Older notifications leave first, even when several are emitted in the
    // same render. Newer ones get a small additional lifetime.
    const effectiveDuration = baseDuration + store.length * 700;
    store = [...store, { ...config, id, duration: effectiveDuration }].slice(-MAX_VISIBLE_TOASTS);
    emit();
    if (effectiveDuration > 0) {
      setTimeout(() => {
        store = store.filter((t) => t.id !== id);
        emit();
      }, effectiveDuration + 300);
    }
    return id;
  },

  success(title: string, description?: string) {
    return this.show({ title, description, variant: "success" });
  },

  error(title: string, description?: string) {
    return this.show({ title, description, variant: "error" });
  },

  dismiss(id: number) {
    store = store.filter((t) => t.id !== id);
    emit();
  },
};

export function useToastStore(): ToastItem[] {
  const [state, setState] = useState<ToastItem[]>([...store]);
  useEffect(() => {
    listeners.add(setState);
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}
