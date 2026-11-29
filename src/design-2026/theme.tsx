"use client";
// Hell/Dunkel-Schalter (Design 2026, Release 066).
// Ob der Schalter erscheint, entscheidet der Super-Admin (theme_switch +
// theme_switch_admins_only, geprüft in /api/platform/availability). Die Wahl
// Hell/Dunkel/Auto merkt sich jedes Gerät selbst. Ist der Schalter für den
// Benutzer nicht freigegeben, gilt immer Hell.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

export type ThemeChoice = "light" | "dark" | "auto";
const PREF_KEY = "d26-theme";
/** „1“, solange der Schalter für diesen Benutzer freigegeben ist (gegen Aufblitzen). */
const OK_KEY = "d26-theme-ok";
const EVENT = "d26-theme-change";

/**
 * Läuft vor dem ersten Zeichnen (layout.tsx), damit dunkle Seiten nicht hell
 * aufblitzen. Liest nur localStorage; Einbettungen bleiben immer hell.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement;if(location.pathname.indexOf("/einbettung")===0)return;if(localStorage.getItem("${OK_KEY}")!=="1")return;var p=localStorage.getItem("${PREF_KEY}");if(p==="dark"||(p==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches)){d.setAttribute("data-theme","dark");d.style.colorScheme="dark";}}catch(e){}})();`;

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* Ohne Speicher gilt die Wahl nur bis zum Neuladen. */
  }
}
function storedChoice(): ThemeChoice {
  const v = read(PREF_KEY);
  return v === "dark" || v === "auto" ? v : "light";
}
const systemDark = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-color-scheme: dark)").matches;

/** Setzt das Attribut auf <html>; nur dort hängen alle Dunkel-Regeln. */
function apply(allowed: boolean, choice: ThemeChoice) {
  const root = document.documentElement;
  if (location.pathname.startsWith("/einbettung")) allowed = false;
  const dark =
    allowed && (choice === "dark" || (choice === "auto" && systemDark()));
  if (dark) {
    root.setAttribute("data-theme", "dark");
    root.style.colorScheme = "dark";
  } else {
    root.removeAttribute("data-theme");
    root.style.colorScheme = "";
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#000000" : "#0B0F1A");
}

// Gemeinsamer Zustand für Knopf oben und Profil-Sheet.
let state = { allowed: false, choice: "light" as ThemeChoice };
const listeners = new Set<() => void>();
function emit() {
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
const snapshot = () => state;
const SERVER_STATE = { allowed: false, choice: "light" as ThemeChoice };
const serverSnapshot = () => SERVER_STATE;

function setAllowed(allowed: boolean) {
  write(OK_KEY, allowed ? "1" : null);
  state = { ...state, allowed };
  apply(allowed, state.choice);
  emit();
}
export function setThemeChoice(choice: ThemeChoice) {
  write(PREF_KEY, choice === "light" ? null : choice);
  state = { ...state, choice };
  apply(state.allowed, choice);
  emit();
  window.dispatchEvent(new Event(EVENT));
}

let started = false;
/** Einmal je Seite: Freigabe laden und auf Änderungen hören. */
function start() {
  if (started) return;
  started = true;
  state = { allowed: read(OK_KEY) === "1", choice: storedChoice() };
  apply(state.allowed, state.choice);
  let pending: AbortController | undefined;
  const refresh = async () => {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    try {
      const r = await fetch("/api/platform/availability", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      // Bei Störung (5xx) den letzten Stand behalten, sonst Antwort übernehmen.
      if (r.status >= 500) return;
      const data = r.ok ? await r.json() : null;
      setAllowed(data?.theme === true);
    } catch {
      /* offline: letzter Stand bleibt */
    }
  };
  void refresh();
  window.addEventListener("platform-features-changed", () => void refresh());
  window.addEventListener("focus", () => void refresh());
  window.addEventListener("storage", (e) => {
    if (e.key === "platform-features-changed") void refresh();
    if (e.key === PREF_KEY) {
      state = { ...state, choice: storedChoice() };
      apply(state.allowed, state.choice);
      emit();
    }
  });
  if (typeof matchMedia === "function")
    matchMedia("(prefers-color-scheme: dark)").addEventListener(
      "change",
      () => {
        if (state.choice === "auto") {
          apply(state.allowed, "auto");
          emit();
        }
      },
    );
}

export function useTheme() {
  useEffect(start, []);
  const s = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  // Für den Knopf: was gerade zu sehen ist (Auto folgt dem Gerät).
  const [sys, setSys] = useState(false);
  useEffect(() => {
    setSys(systemDark());
  }, [s.choice]);
  const dark = s.choice === "dark" || (s.choice === "auto" && sys);
  return { ...s, dark, setChoice: setThemeChoice };
}

/** Runder Knopf oben neben der Glocke: wechselt direkt zwischen Hell und Dunkel. */
export function ThemeToggleButton() {
  const { allowed, dark, setChoice } = useTheme();
  if (!allowed) return null;
  return (
    <button
      type="button"
      className="d26-theme-btn"
      aria-label={dark ? "Helle Darstellung" : "Dunkle Darstellung"}
      data-tip={dark ? "Hell" : "Dunkel"}
      onClick={() => setChoice(dark ? "light" : "dark")}
    >
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

const OPTIONS: [ThemeChoice, string, typeof Sun][] = [
  ["light", "Hell", Sun],
  ["dark", "Dunkel", Moon],
  ["auto", "Auto", Monitor],
];

/** Abschnitt „Darstellung“ im Profil-Sheet. */
export function ThemeSection() {
  const { allowed, choice, dark, setChoice } = useTheme();
  if (!allowed) return null;
  return (
    <>
      <p className="d26-nav-label">Darstellung</p>
      <div className="d26-nav-list">
        <div className="d26-nav-row d26-theme-row">
          <span className="d26-nav-row-icon tone-purple">
            {dark ? <Moon size={16} /> : <Sun size={16} />}
          </span>
          <span>Erscheinungsbild</span>
          <div
            className="d26-theme-seg"
            role="radiogroup"
            aria-label="Erscheinungsbild"
          >
            {OPTIONS.map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={choice === value}
                className={choice === value ? "is-on" : ""}
                onClick={() => setChoice(value)}
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="d26-theme-hint">
        {choice === "auto"
          ? "Auto folgt der Einstellung dieses Geräts."
          : "Gilt für dieses Gerät."}
      </p>
    </>
  );
}
