"use client";
// Design 2026: Schnellsuche im Stil von Spotlight (⌘K / Strg+K).
// Rein für die Navigation: öffnet nur Seiten, die schon im Menü stehen.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  CornerDownLeft,
  History,
  Bell,
  Keyboard,
  LayoutGrid,
  Moon,
  PanelLeft,
} from "lucide-react";
import { useTheme } from "./theme";
import {
  BELL_TOGGLE,
  SHORTCUTS_OPEN,
  SIDEBAR_TOGGLE,
} from "./motion/shortcuts";
import type { LucideIcon } from "lucide-react";

export type SpotlightItem = {
  href: string;
  title: string;
  icon: LucideIcon;
  group?: string;
  hint?: string;
  /** Befehl statt Link: läuft direkt, ohne Seitenwechsel. */
  run?: () => void;
  /** Taste, die dasselbe direkt auslöst (nur zur Anzeige). */
  key?: string;
};

/** Merkt sich „Zentrale anpassen“ über den Seitenwechsel hinweg. */
export const EDIT_ON_LOAD = "d26-zentrale-edit-on-load";

/** Fundstelle im Titel hervorheben. */
function Mark({ text, query }: { text: string; query: string }) {
  const i = query ? text.toLowerCase().indexOf(query) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <b className="d26m-hl">{text.slice(i, i + query.length)}</b>
      {text.slice(i + query.length)}
    </>
  );
}

const RECENT_KEY = "d26-recent-pages";
function readRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function Spotlight({
  items,
  extra = [],
  admin = false,
}: {
  items: SpotlightItem[];
  extra?: SpotlightItem[];
  /** Admin: Befehl „Zentrale anpassen“. */
  admin?: boolean;
}) {
  const theme = useTheme();
  const router = useRouter();
  const commands = useMemo<SpotlightItem[]>(() => {
    const fire = (name: string) => () => window.dispatchEvent(new Event(name));
    const list: SpotlightItem[] = [
      ...(theme.allowed
        ? [
            {
              href: "#cmd-theme",
              title: theme.dark ? "Helle Darstellung" : "Dunkle Darstellung",
              icon: Moon,
              key: "D",
              run: () => theme.setChoice(theme.dark ? "light" : "dark"),
            },
          ]
        : []),
      {
        href: "#cmd-sidebar",
        title: "Seitenleiste ein- oder ausklappen",
        icon: PanelLeft,
        key: "[",
        run: fire(SIDEBAR_TOGGLE),
      },
      {
        href: "#cmd-bell",
        title: "Glocke öffnen",
        icon: Bell,
        key: "N",
        run: fire(BELL_TOGGLE),
      },
      ...(admin
        ? [
            {
              href: "#cmd-edit",
              title: "Zentrale anpassen",
              icon: LayoutGrid,
              key: "E",
              run: () => {
                if (window.location.pathname === "/admin")
                  window.dispatchEvent(new Event("d26-zentrale-edit"));
                else {
                  try {
                    sessionStorage.setItem(EDIT_ON_LOAD, "1");
                  } catch {}
                  router.push("/admin");
                }
              },
            },
          ]
        : []),
      {
        href: "#cmd-keys",
        title: "Tastenkürzel anzeigen",
        icon: Keyboard,
        key: "?",
        run: fire(SHORTCUTS_OPEN),
      },
    ];
    return list.map((c) => ({ ...c, group: "Befehle" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme.allowed, theme.dark, admin]);
  const [recent, setRecent] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const pathname = window.location.pathname;
    const next = [
      pathname,
      ...readRecent().filter((p) => p !== pathname),
    ].slice(0, 5);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* Kein Verlauf möglich. */
    }
    setRecent(next.slice(1));
  }, [open]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const commandMode = query.trimStart().startsWith(">");
  const q = query.trim().replace(/^>\s*/, "").toLowerCase();
  const results = useMemo(() => {
    if (commandMode)
      return commands.filter((c) => c.title.toLowerCase().includes(q));
    if (!q) {
      const seen = recent
        .map((href) => items.find((i) => i.href === href))
        .filter((i): i is SpotlightItem => !!i)
        .slice(0, 3)
        .map((i) => ({ ...i, group: "Zuletzt besucht", icon: History }));
      return [
        ...seen,
        ...extra.filter((i) => i.group === "Aktionen"),
        ...commands,
        ...items,
      ];
    }
    return [...items, ...extra, ...commands].filter((i) =>
      [i.title, i.group, i.hint].join(" ").toLowerCase().includes(q),
    );
  }, [items, extra, commands, q, commandMode, recent]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    // Suchfeld im Menü und „Mehr“-Sheet öffnen dieselbe Suche.
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("d26-spotlight-open", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("d26-spotlight-open", onOpen);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);
  function go(item?: SpotlightItem) {
    if (!item) return;
    setOpen(false);
    if (item.run) return item.run();
    router.push(item.href);
  }
  return (
    <>
      <button
        type="button"
        className="d26-spotlight-trigger"
        onClick={() => setOpen(true)}
        aria-label="Suchen"
      >
        <Search size={15} />
        <span>Suchen</span>
        <kbd>⌘K</kbd>
      </button>
      {open && (
        <div
          className="d26-spotlight-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="d26-spotlight" role="dialog" aria-label="Suchen">
            <label className="d26-spotlight-input">
              <Search size={20} />
              <input
                ref={input}
                value={query}
                placeholder="Seite, Spieler, Training – oder > für Befehle"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((a) => Math.min(a + 1, results.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((a) => Math.max(a - 1, 0));
                  } else if (e.key === "Enter") go(results[active]);
                  else if (e.key === "Tab") {
                    // Tab springt zwischen Suche und Befehlen.
                    e.preventDefault();
                    setQuery((v) => (v.startsWith(">") ? "" : "> "));
                    setActive(0);
                  }
                }}
              />
              <kbd>esc</kbd>
            </label>
            <ul>
              {results.map((item, i) => (
                <li key={`${item.group}-${item.href}-${i}`}>
                  <button
                    type="button"
                    className={i === active ? "is-active" : ""}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(item)}
                  >
                    <span className="d26-spotlight-icon">
                      <item.icon size={17} />
                    </span>
                    <span>
                      <span className="d26m-title">
                        <Mark text={item.title} query={q} />
                      </span>
                      {item.hint && <em>{item.hint}</em>}
                    </span>
                    {item.key && <kbd className="d26m-cmd-key">{item.key}</kbd>}
                    {item.group && <small>{item.group}</small>}
                    <CornerDownLeft size={14} className="d26-enter" />
                  </button>
                </li>
              ))}
              {!results.length && (
                <li className="d26-spotlight-empty">Nichts gefunden.</li>
              )}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
