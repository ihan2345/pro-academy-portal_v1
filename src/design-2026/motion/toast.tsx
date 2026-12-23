"use client";
// Design 2026 · Interaktionen: kurze Meldungen mit „Rückgängig“.
// Jede umkehrbare Aktion meldet sich hier; ⌘Z / Strg+Z nimmt die letzte
// zurück, solange ihre Meldung noch sichtbar ist.
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { RotateCcw, X } from "lucide-react";

type Undo = () => void | Promise<void>;
type Item = { id: number; text: string; undo?: Undo; leaving?: boolean };

const LIFE = 5000;
let items: Item[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY: Item[] = [];

function dismiss(id: number) {
  if (!items.some((i) => i.id === id && !i.leaving)) return;
  items = items.map((i) => (i.id === id ? { ...i, leaving: true } : i));
  emit();
  setTimeout(() => {
    items = items.filter((i) => i.id !== id);
    emit();
  }, 260);
}

/** Meldung zeigen; mit `undo` erscheint der Knopf „Rückgängig“. */
export function notify(text: string, undo?: Undo) {
  const id = ++seq;
  items = [...items.slice(-2), { id, text, undo }];
  emit();
  setTimeout(() => dismiss(id), LIFE);
  return id;
}

async function runUndo(item: Item) {
  dismiss(item.id);
  try {
    await item.undo?.();
    notify("Rückgängig gemacht");
  } catch (e) {
    notify(e instanceof Error ? e.message : "Rückgängig ist fehlgeschlagen.");
  }
}

/** Letzte noch sichtbare Aktion mit Rückgängig zurücknehmen. */
export function undoLast() {
  const last = [...items].reverse().find((i) => i.undo && !i.leaving);
  if (!last) return false;
  void runUndo(last);
  return true;
}

export function ToastHost() {
  const list = useSyncExternalStore(
    subscribe,
    () => items,
    () => EMPTY,
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable='true']"))
        return;
      if (undoLast()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!list.length || typeof document === "undefined") return null;
  // Am <body>: die Kopfzeile (Glas-Effekt) würde „fixed“ sonst einfangen.
  return createPortal(
    <div className="d26m-toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`d26m-toast ${t.leaving ? "is-out" : ""}`}>
          <span>{t.text}</span>
          {t.undo && (
            <button type="button" onClick={() => void runUndo(t)}>
              <RotateCcw size={13} /> Rückgängig
            </button>
          )}
          <button
            type="button"
            className="d26m-toast-x"
            aria-label="Meldung schließen"
            onClick={() => dismiss(t.id)}
          >
            <X size={14} />
          </button>
          <i className="d26m-toast-bar" aria-hidden="true" />
        </div>
      ))}
    </div>,
    document.body,
  );
}
