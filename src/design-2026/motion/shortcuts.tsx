"use client";
// Design 2026 · Interaktionen: Tastenkürzel für das ganze Portal, die
// Übersicht hinter „?“ und die gleitende Markierung der Segment-Schalter.
// Seiten mit eigenen Kürzeln (Zentrale, Spielerliste) hören auf eigene
// Ereignisse; hier landen nur die globalen Tasten.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Keyboard, X } from "lucide-react";
import { useTheme } from "../theme";
import { notify } from "./toast";

export const SIDEBAR_TOGGLE = "d26-sidebar-toggle";
export const BELL_TOGGLE = "d26-bell-toggle";
export const SHORTCUTS_OPEN = "d26-shortcuts-open";

/** Tippt der Nutzer gerade in ein Feld? Dann gelten keine Einzeltasten. */
export function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el?.closest?.(
    "input, textarea, select, [contenteditable='true'], [role='textbox']",
  );
}
/** Liegt ein Sheet, Dialog oder die Suche über der Seite? */
export function overlayOpen() {
  return !!document.querySelector(
    ".d26-sheet-layer, .d26-spotlight-backdrop, .modal-backdrop:not([hidden]), .d26m-keys",
  );
}

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: "Überall",
    rows: [
      ["⌘ K", "Suchen, Spieler finden, Befehle (mit > nur Befehle)"],
      ["D", "Hell / Dunkel"],
      ["[", "Seitenleiste ein- oder ausklappen"],
      ["N", "Glocke öffnen"],
      ["⌘ Z", "Letzte Aktion rückgängig"],
      ["?", "Diese Übersicht"],
      ["Esc", "Schließen"],
    ],
  },
  {
    title: "Zentrale",
    rows: [
      ["E", "Kacheln anpassen"],
      ["1 – 3", "Heute / Morgen / 7 Tage"],
    ],
  },
  {
    title: "Spielerliste (Ansicht Liste)",
    rows: [
      ["J / K", "Nächste / vorige Zeile"],
      ["X", "Zeile auswählen"],
      ["↵", "Details öffnen"],
    ],
  },
];

export function ShortcutLayer() {
  const [open, setOpen] = useState(false);
  const { allowed, dark, setChoice } = useTheme();
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(SHORTCUTS_OPEN, onOpen);
    return () => window.removeEventListener(SHORTCUTS_OPEN, onOpen);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key === "Escape") return setOpen(false);
      if (e.key === "?") {
        e.preventDefault();
        return setOpen((o) => !o);
      }
      if (overlayOpen()) return;
      const key = e.key.toLowerCase();
      if (key === "d") {
        if (!allowed)
          return void notify(
            "Hell/Dunkel ist für dein Konto noch nicht freigeschaltet.",
          );
        const before = dark ? "dark" : "light";
        setChoice(dark ? "light" : "dark");
        notify(dark ? "Helle Darstellung" : "Dunkle Darstellung", () =>
          setChoice(before),
        );
      } else if (key === "[") window.dispatchEvent(new Event(SIDEBAR_TOGGLE));
      else if (key === "n") window.dispatchEvent(new Event(BELL_TOGGLE));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [allowed, dark, setChoice]);
  useSegmentGlide();
  if (!open) return null;
  return createPortal(
    <div
      className="d26m-keys"
      onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div className="d26m-keys-card" role="dialog" aria-label="Tastenkürzel">
        <header>
          <Keyboard size={18} />
          <b>Tastenkürzel</b>
          <button
            type="button"
            aria-label="Schließen"
            onClick={() => setOpen(false)}
          >
            <X size={16} />
          </button>
        </header>
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h4>{g.title}</h4>
            {g.rows.map(([k, label]) => (
              <div key={k + label} className="d26m-keys-row">
                <span>{label}</span>
                <kbd>{k}</kbd>
              </div>
            ))}
          </section>
        ))}
        <p>Jede umkehrbare Aktion meldet sich unten mit „Rückgängig“.</p>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Gleitende Markierung für alle Segment-Schalter (.d26-segments): setzt nur
 * Position und Breite des aktiven Knopfs als CSS-Variablen; das Gleiten
 * übernimmt CSS. Ohne JavaScript bleibt die bisherige feste Markierung.
 */
function useSegmentGlide() {
  useEffect(() => {
    let frame = 0;
    const place = () => {
      frame = 0;
      document.querySelectorAll<HTMLElement>(".d26-segments").forEach((seg) => {
        const on = seg.querySelector<HTMLElement>(":scope > .is-active");
        if (!on || !seg.offsetWidth) return seg.classList.remove("d26m-glide");
        seg.style.setProperty("--seg-x", `${on.offsetLeft}px`);
        seg.style.setProperty("--seg-y", `${on.offsetTop}px`);
        seg.style.setProperty("--seg-w", `${on.offsetWidth}px`);
        seg.style.setProperty("--seg-h", `${on.offsetHeight}px`);
        if (!seg.classList.contains("d26m-glide"))
          requestAnimationFrame(() => seg.classList.add("d26m-glide"));
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const watch = new MutationObserver((records) => {
      if (
        records.some(
          (r) =>
            r.type === "childList" ||
            (r.target as HTMLElement).closest?.(".d26-segments"),
        )
      )
        schedule();
    });
    watch.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, []);
}
