"use client";
// Design 2026 · Spielerliste mit Profi-Gesten und Ansichts-Optionen.
// Name = Vorschaukarte · Rechtsklick/„…“ = Menü · Doppelklick auf Team =
// direkt ändern (nur Admin, mit Rückgängig) · Häkchen = Aktionsleiste ·
// Zeile = Details rechts · J/K/X/↵ mit der Tastatur.
// Liest dieselben Zeilen wie die Kartenansicht; einzige Schreibaktion ist
// das Team (dieselbe Admin-Schnittstelle wie „Angaben des Kindes bearbeiten“,
// nur Vorname, Nachname, Jahrgang und Team werden mitgeschickt).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Filter,
  Link2,
  MoreHorizontal,
  SlidersHorizontal,
  Stamp,
  Tag,
  UserRound,
  Users,
  X,
} from "lucide-react";
import type { PlayerProfileCard } from "@/lib/player-profiles";
import { childInitials } from "@/lib/parent-profile";
import { formatDate } from "@/lib/domain";
import { Sheet } from "./ui";
import { notify } from "./motion/toast";
import { isTyping, overlayOpen } from "./motion/shortcuts";

type Col = "team" | "abo" | "units" | "since" | "parents";
const COLS: [Col, string][] = [
  ["team", "Team"],
  ["abo", "Abo"],
  ["units", "Trainings"],
  ["since", "Mitglied seit"],
  ["parents", "Eltern"],
];
export type ListView = {
  mode: "cards" | "list";
  density: "dense" | "normal" | "roomy";
  hidden: Col[];
  group: boolean;
  avatars: boolean;
};
const VIEW_KEY = "d26-player-view-v1";
const DEFAULT_VIEW: ListView = {
  mode: "list",
  density: "normal",
  hidden: ["parents"],
  group: false,
  avatars: true,
};

export function useListView() {
  const [view, setView] = useState<ListView>(DEFAULT_VIEW);
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
      if (s) setView({ ...DEFAULT_VIEW, ...s });
    } catch {}
  }, []);
  const update = (patch: Partial<ListView>) =>
    setView((v) => {
      const next = { ...v, ...patch };
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  return [view, update] as const;
}

/** Kleiner Schalter im Stil der Skizze. */
function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="d26m-opt"
      onClick={onChange}
    >
      <span>{label}</span>
      <i className={`d26-switch ${on ? "is-on" : ""}`}>
        <i />
      </i>
    </button>
  );
}

function Segments<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="d26-segments is-small d26m-seg-full" role="tablist">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          className={value === v ? "is-active" : ""}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** „Ansicht“-Knopf mit Menü: Darstellung, Zeilenhöhe, Spalten, Gruppieren. */
export function ViewMenu({
  view,
  update,
}: {
  view: ListView;
  update: (patch: Partial<ListView>) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) =>
      !root.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  const list = view.mode === "list";
  return (
    <div className="d26m-view" ref={root}>
      <button
        type="button"
        className={`d26-chip ${open ? "is-active" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <SlidersHorizontal size={14} /> Ansicht
      </button>
      {open && (
        <div className="d26m-menu d26m-view-menu" role="dialog">
          <p className="d26m-menu-lab">Darstellung</p>
          <Segments
            value={view.mode}
            options={[
              ["list", "Liste"],
              ["cards", "Karten"],
            ]}
            onChange={(mode) => update({ mode })}
          />
          {list && (
            <>
              <p className="d26m-menu-lab">Zeilenhöhe</p>
              <Segments
                value={view.density}
                options={[
                  ["dense", "Kompakt"],
                  ["normal", "Normal"],
                  ["roomy", "Luftig"],
                ]}
                onChange={(density) => update({ density })}
              />
              <p className="d26m-menu-lab">Spalten</p>
              {COLS.map(([c, label]) => (
                <Switch
                  key={c}
                  label={label}
                  on={!view.hidden.includes(c)}
                  onChange={() =>
                    update({
                      hidden: view.hidden.includes(c)
                        ? view.hidden.filter((x) => x !== c)
                        : [...view.hidden, c],
                    })
                  }
                />
              ))}
              <hr />
              <Switch
                label="Nach Team gruppieren"
                on={view.group}
                onChange={() => update({ group: !view.group })}
              />
              <Switch
                label="Initialen zeigen"
                on={view.avatars}
                onChange={() => update({ avatars: !view.avatars })}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

async function saveTeam(row: PlayerProfileCard, team: string) {
  const res = await fetch("/api/admin/player-profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      child_id: row.id,
      first_name: row.first_name,
      last_name: row.last_name,
      birth_year: row.birth_year,
      team,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Team nicht gespeichert.");
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify(done);
  } catch {
    notify("Kopieren wird von diesem Browser nicht erlaubt.");
  }
}

const hue = (id: string) =>
  [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function Avatar({ row }: { row: PlayerProfileCard }) {
  const h = hue(row.id);
  return (
    <i
      className="d26m-av"
      aria-hidden
      style={{
        background: `linear-gradient(135deg, hsl(${h} 70% 60%), hsl(${(h + 40) % 360} 70% 45%))`,
      }}
    >
      {childInitials(row.first_name, row.last_name)}
    </i>
  );
}

type Menu = { x: number; y: number; row: PlayerProfileCard } | null;

export function PlayerList({
  rows,
  base,
  admin,
  view,
  onRows,
}: {
  rows: PlayerProfileCard[];
  /** z. B. /admin/elternprofile */
  base: string;
  admin: boolean;
  view: ListView;
  /** Zeilen lokal ändern (Team), ohne die Liste neu zu laden. */
  onRows: (fn: (rows: PlayerProfileCard[]) => PlayerProfileCard[]) => void;
}) {
  const router = useRouter();
  const area = base.startsWith("/admin/") ? "/admin" : "/team";
  const profile = (r: PlayerProfileCard) => `${area}/spieler/${r.id}`;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const [detail, setDetail] = useState<PlayerProfileCard | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [teamFilter, setTeamFilter] = useState<string | null>(null);
  const [peek, setPeek] = useState<{
    row: PlayerProfileCard;
    x: number;
    y: number;
  } | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pressed = useRef(false);
  const visible = useMemo(() => {
    const list = teamFilter
      ? rows.filter((r) => (r.team || "Ohne Team") === teamFilter)
      : rows;
    return view.group
      ? [...list].sort((a, b) =>
          (a.team || "~").localeCompare(b.team || "~", "de"),
        )
      : list;
  }, [rows, teamFilter, view.group]);
  const teams = useMemo(
    () =>
      [...new Set(rows.map((r) => r.team).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "de"),
      ),
    [rows],
  );
  const show = (c: Col) => !view.hidden.includes(c);

  async function changeTeam(row: PlayerProfileCard, team: string) {
    const old = row.team;
    team = team.trim();
    if (team === old) return;
    const apply = (t: string) =>
      onRows((list) =>
        list.map((r) => (r.id === row.id ? { ...r, team: t } : r)),
      );
    apply(team);
    try {
      await saveTeam(row, team);
      notify(
        `${row.first_name}: ${old || "ohne Team"} → ${team || "ohne Team"}`,
        async () => {
          await saveTeam({ ...row, team }, old);
          apply(old);
        },
      );
    } catch (e) {
      apply(old);
      notify(e instanceof Error ? e.message : "Team nicht gespeichert.");
    }
  }

  // Tastatur: J/K bewegen, X wählt, ↵ öffnet Details, Esc hebt Auswahl auf.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (overlayOpen() || menu) return;
      const ids = visible.map((r) => r.id);
      const i = focus ? ids.indexOf(focus) : -1;
      const k = e.key.toLowerCase();
      if (k === "j" || k === "k") {
        e.preventDefault();
        const next =
          ids[Math.max(0, Math.min(ids.length - 1, i + (k === "j" ? 1 : -1)))];
        setFocus(next ?? null);
        document
          .querySelector(`[data-row="${next}"]`)
          ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } else if (k === "x" && focus) {
        toggle(focus);
      } else if (e.key === "Enter" && focus) {
        e.preventDefault();
        setDetail(visible.find((r) => r.id === focus) ?? null);
      } else if (e.key === "Escape" && sel.size) setSel(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) =>
      !(e.target as HTMLElement).closest(".d26m-ctx") && setMenu(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    window.addEventListener("scroll", () => setMenu(null), {
      once: true,
      capture: true,
    });
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
    };
  }, [menu]);

  function toggle(id: string) {
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  const allOn = visible.length > 0 && visible.every((r) => sel.has(r.id));
  const chosen = rows.filter((r) => sel.has(r.id));

  const head = (
    <div className="d26m-tr is-head" role="row">
      <button
        type="button"
        className={`d26m-cb ${allOn ? "is-on" : ""}`}
        aria-label={allOn ? "Auswahl aufheben" : "Alle auswählen"}
        onClick={() =>
          setSel(allOn ? new Set() : new Set(visible.map((r) => r.id)))
        }
      >
        <Check size={12} strokeWidth={3} />
      </button>
      <span>Spieler</span>
      {show("team") && <span>Team</span>}
      {show("abo") && <span>Abo</span>}
      {show("units") && <span>Trainings</span>}
      {show("since") && <span>Mitglied seit</span>}
      {show("parents") && <span>Eltern</span>}
      <span />
    </div>
  );

  let lastTeam: string | null = null;
  return (
    <div className={`d26m-list is-${view.density}`}>
      {teamFilter && (
        <p className="d26m-filter">
          <Filter size={13} /> Team: <b>{teamFilter}</b>
          <button type="button" onClick={() => setTeamFilter(null)}>
            <X size={13} /> Filter entfernen
          </button>
        </p>
      )}
      <div className="d26m-table" role="table" aria-label="Spielerliste">
        {head}
        {visible.map((r) => {
          const groupRow =
            view.group && (r.team || "Ohne Team") !== lastTeam ? (
              <div className="d26m-tr is-group" role="row">
                <span>{(lastTeam = r.team || "Ohne Team")}</span>
                <small>
                  {
                    visible.filter((x) => (x.team || "Ohne Team") === lastTeam)
                      .length
                  }
                </small>
              </div>
            ) : null;
          const on = sel.has(r.id);
          return (
            <Fragment key={r.id}>
              {groupRow}
              <div
                role="row"
                data-row={r.id}
                className={[
                  "d26m-tr",
                  on ? "is-sel" : "",
                  focus === r.id ? "is-focus" : "",
                  detail?.id === r.id ? "is-open" : "",
                ].join(" ")}
                onClick={(e) => {
                  if (
                    (e.target as HTMLElement).closest(
                      "button,a,input,.d26m-team",
                    )
                  )
                    return;
                  // Langes Drücken hat schon das Menü geöffnet.
                  if (pressed.current) {
                    pressed.current = false;
                    return;
                  }
                  setFocus(r.id);
                  setDetail(r);
                }}
                // Touch: lange drücken = Menü (iPhone kennt kein Rechtsklick-Ereignis).
                onPointerDown={(e) => {
                  if (e.pointerType === "mouse") return;
                  const { clientX: x, clientY: y } = e;
                  pressed.current = false;
                  clearTimeout(press.current);
                  press.current = setTimeout(() => {
                    pressed.current = true;
                    setFocus(r.id);
                    setMenu({ x: x - 120, y: y + 12, row: r });
                    navigator.vibrate?.(10);
                  }, 520);
                }}
                onPointerMove={(e) => {
                  if (e.pointerType !== "mouse") clearTimeout(press.current);
                }}
                onPointerUp={() => clearTimeout(press.current)}
                onPointerCancel={() => clearTimeout(press.current)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setFocus(r.id);
                  setMenu({ x: e.clientX, y: e.clientY, row: r });
                }}
              >
                <button
                  type="button"
                  className={`d26m-cb ${on ? "is-on" : ""}`}
                  aria-label={`${r.name} auswählen`}
                  aria-pressed={on}
                  onClick={() => toggle(r.id)}
                >
                  <Check size={12} strokeWidth={3} />
                </button>
                <span className="d26m-who">
                  {view.avatars && <Avatar row={r} />}
                  <b
                    onMouseEnter={(e) => {
                      const b = e.currentTarget.getBoundingClientRect();
                      clearTimeout(peekTimer.current);
                      peekTimer.current = setTimeout(
                        () => setPeek({ row: r, x: b.left, y: b.bottom }),
                        350,
                      );
                    }}
                    onMouseLeave={() => {
                      clearTimeout(peekTimer.current);
                      peekTimer.current = setTimeout(() => setPeek(null), 150);
                    }}
                  >
                    {r.name}
                  </b>
                  <small>{r.age}</small>
                </span>
                {show("team") && (
                  <span>
                    {editing === r.id ? (
                      <input
                        className="d26m-team-input"
                        autoFocus
                        onFocus={(e) => e.currentTarget.select()}
                        defaultValue={r.team}
                        maxLength={40}
                        list="d26m-teams"
                        aria-label={`Team von ${r.name}`}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                          if (e.key === "Escape") {
                            e.currentTarget.value = r.team;
                            setEditing(null);
                          }
                        }}
                        onBlur={(e) => {
                          setEditing(null);
                          void changeTeam(r, e.currentTarget.value);
                        }}
                      />
                    ) : (
                      <span
                        className="d26m-team"
                        data-tip={
                          admin
                            ? "Doppelklick: Team ändern"
                            : "Doppelklick: nach Team filtern"
                        }
                        onDoubleClick={() =>
                          admin
                            ? setEditing(r.id)
                            : setTeamFilter(r.team || "Ohne Team")
                        }
                      >
                        {r.team || "–"}
                      </span>
                    )}
                  </span>
                )}
                {show("abo") && (
                  <span className="d26m-abo">
                    {r.products.join(" · ") || "Aktives Abo"}
                  </span>
                )}
                {show("units") && (
                  <span
                    className="d26m-units"
                    data-tip={`${r.stats.all.count} Trainings gesamt, ${r.stats.month.count} in diesem Monat`}
                  >
                    <i>
                      <em
                        style={{
                          width: `${Math.min(100, (r.stats.month.count / 8) * 100)}%`,
                        }}
                      />
                    </i>
                    <small>
                      {r.stats.all.count} · {r.stats.month.count} im Monat
                    </small>
                  </span>
                )}
                {show("since") && (
                  <span className="d26m-muted">
                    {r.since ? formatDate(r.since) : "–"}
                  </span>
                )}
                {show("parents") && (
                  <span className="d26m-muted">
                    {r.parents.map((p) => p.name).join(", ") || "–"}
                  </span>
                )}
                <span className="d26m-qa">
                  <Link
                    href={`${profile(r)}#stempelkarte`}
                    aria-label={`Stempelkarte von ${r.name}`}
                    data-tip="Stempelkarte"
                    prefetch={false}
                  >
                    <Stamp size={15} />
                  </Link>
                  <button
                    type="button"
                    aria-label={`Menü für ${r.name}`}
                    onClick={(e) => {
                      const b = e.currentTarget.getBoundingClientRect();
                      setMenu({ x: b.right - 230, y: b.bottom + 6, row: r });
                    }}
                  >
                    <MoreHorizontal size={16} />
                  </button>
                </span>
              </div>
            </Fragment>
          );
        })}
      </div>
      <datalist id="d26m-teams">
        {teams.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      {/* Aktionsleiste für die Auswahl */}
      <div
        className={`d26m-bulk ${sel.size ? "is-on" : ""}`}
        aria-hidden={!sel.size}
      >
        <b>{sel.size} ausgewählt</b>
        <button
          type="button"
          onClick={() =>
            void copy(
              chosen.map((r) => r.name).join("\n"),
              `${chosen.length} Namen kopiert`,
            )
          }
        >
          <Copy size={14} /> Namen kopieren
        </button>
        <button
          type="button"
          onClick={() =>
            void copy(
              [
                "Name\tTeam\tAbo\tTrainings\tEltern",
                ...chosen.map((r) =>
                  [
                    r.name,
                    r.team,
                    r.products.join(", "),
                    r.stats.all.count,
                    r.parents.map((p) => p.name).join(", "),
                  ].join("\t"),
                ),
              ].join("\n"),
              "Tabelle kopiert (in Excel oder Numbers einfügen)",
            )
          }
        >
          <Users size={14} /> Als Tabelle kopieren
        </button>
        <button
          type="button"
          className="d26m-bulk-x"
          aria-label="Auswahl aufheben"
          onClick={() => setSel(new Set())}
        >
          <X size={15} />
        </button>
      </div>

      {peek &&
        createPortal(
          <div
            className="d26m-peek"
            style={{
              left: Math.min(window.innerWidth - 300, peek.x),
              top:
                peek.y + 230 > window.innerHeight ? peek.y - 250 : peek.y + 8,
            }}
            onMouseEnter={() => clearTimeout(peekTimer.current)}
            onMouseLeave={() => setPeek(null)}
          >
            <PeekCard row={peek.row} />
          </div>,
          document.body,
        )}

      {menu &&
        createPortal(
          <ContextMenu
            menu={menu}
            admin={admin}
            teams={teams}
            onClose={() => setMenu(null)}
            open={() => router.push(profile(menu.row))}
            stamps={() => router.push(`${profile(menu.row)}#stempelkarte`)}
            parent={(id) => router.push(`${base}/${id}`)}
            details={() => setDetail(menu.row)}
            filter={() => setTeamFilter(menu.row.team || "Ohne Team")}
            team={(t) =>
              t === null
                ? setEditing(menu.row.id)
                : void changeTeam(menu.row, t)
            }
            copyName={() => void copy(menu.row.name, "Name kopiert")}
            copyLink={() =>
              void copy(
                new URL(profile(menu.row), window.location.origin).href,
                "Profil-Link kopiert",
              )
            }
          />,
          document.body,
        )}

      <Sheet
        open={!!detail}
        onClose={() => setDetail(null)}
        eyebrow={
          detail ? `${detail.age}${detail.team ? ` · ${detail.team}` : ""}` : ""
        }
        title={detail?.name ?? ""}
        footer={
          detail && (
            <Link href={profile(detail)} className="d26-btn is-primary">
              Profil öffnen <ArrowUpRight size={16} />
            </Link>
          )
        }
      >
        {detail && <Details row={detail} base={base} area={area} />}
      </Sheet>
    </div>
  );
}

function Stats({ row }: { row: PlayerProfileCard }) {
  return (
    <div className="d26m-stats">
      <div>
        <small>Trainings</small>
        <b>{row.stats.all.count}</b>
      </div>
      <div>
        <small>Diesen Monat</small>
        <b>{row.stats.month.count}</b>
      </div>
      <div>
        <small>Monate dabei</small>
        <b>{row.months}</b>
      </div>
    </div>
  );
}

function PeekCard({ row }: { row: PlayerProfileCard }) {
  return (
    <>
      <div className="d26m-peek-head">
        <Avatar row={row} />
        <div>
          <b>{row.name}</b>
          <small>
            {row.age}
            {row.team ? ` · ${row.team}` : ""}
          </small>
        </div>
      </div>
      <Stats row={row} />
      <p>
        <span className="d26-pill tone-purple">
          {row.products.join(" · ") || "Aktives Abo"}
        </span>
        <small>Klick auf die Zeile → Details</small>
      </p>
    </>
  );
}

function Details({
  row,
  base,
  area,
}: {
  row: PlayerProfileCard;
  base: string;
  area: string;
}) {
  const hours = new Intl.NumberFormat("de-DE", {
    maximumFractionDigits: 1,
  }).format(row.stats.all.minutes / 60);
  return (
    <div className="d26m-details">
      <Stats row={row} />
      <dl className="d26-facts">
        <div>
          <dt>Abo</dt>
          <dd>{row.products.join(" · ") || "Aktives Abo"}</dd>
        </div>
        <div>
          <dt>Mitglied seit</dt>
          <dd>{row.since ? formatDate(row.since) : "–"}</dd>
        </div>
        <div>
          <dt>Trainingsstunden</dt>
          <dd>{hours}</dd>
        </div>
        <div>
          <dt>Besuchte Camps</dt>
          <dd>{row.camps ?? "–"}</dd>
        </div>
        {row.club && (
          <div>
            <dt>Verein</dt>
            <dd>{row.club}</dd>
          </div>
        )}
        {row.position && (
          <div>
            <dt>Position</dt>
            <dd>{row.position}</dd>
          </div>
        )}
      </dl>
      <h4>Familie</h4>
      <div className="d26-mini-list">
        {row.parents.map((p) => (
          <Link
            key={p.id}
            className="d26m-detail-link"
            href={`${base}/${p.id}`}
          >
            <UserRound size={15} /> {p.name} <ArrowUpRight size={14} />
          </Link>
        ))}
        {!row.parents.length && (
          <p className="d26-empty">Kein aktives Elternprofil zugeordnet.</p>
        )}
        <Link
          className="d26m-detail-link"
          href={`${area}/spieler/${row.id}#stempelkarte`}
        >
          <Stamp size={15} /> Stempelkarte <ArrowUpRight size={14} />
        </Link>
      </div>
    </div>
  );
}

function ContextMenu({
  menu,
  admin,
  teams,
  onClose,
  open,
  stamps,
  parent,
  details,
  filter,
  team,
  copyName,
  copyLink,
}: {
  menu: NonNullable<Menu>;
  admin: boolean;
  teams: string[];
  onClose: () => void;
  open: () => void;
  stamps: () => void;
  parent: (id: string) => void;
  details: () => void;
  filter: () => void;
  /** null = Freitext in der Zeile bearbeiten */
  team: (t: string | null) => void;
  copyName: () => void;
  copyLink: () => void;
}) {
  const { row } = menu;
  const [sub, setSub] = useState(false);
  const item = (
    icon: ReactNode,
    label: string,
    run: () => void,
    key?: string,
  ) => (
    <button
      key={label}
      type="button"
      className="d26m-mi"
      onClick={() => {
        onClose();
        run();
      }}
    >
      {icon}
      <span>{label}</span>
      {key && <kbd>{key}</kbd>}
    </button>
  );
  return (
    <div
      className="d26m-menu d26m-ctx"
      role="menu"
      style={{
        left: Math.max(8, Math.min(menu.x, window.innerWidth - 250)),
        top: Math.max(8, Math.min(menu.y, window.innerHeight - 380)),
      }}
    >
      <p className="d26m-menu-lab">{row.name}</p>
      {item(<UserRound size={15} />, "Profil öffnen", open)}
      {item(<SlidersHorizontal size={15} />, "Details rechts", details, "↵")}
      {item(<Stamp size={15} />, "Stempelkarte öffnen", stamps)}
      {row.parents.map((p) =>
        item(<Users size={15} />, `Elternprofil ${p.name}`, () => parent(p.id)),
      )}
      {admin && (
        <div
          className={`d26m-mi has-sub ${sub ? "is-open" : ""}`}
          tabIndex={0}
          role="menuitem"
          aria-expanded={sub}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest(".d26m-sub")) return;
            setSub((v) => !v);
          }}
        >
          <Tag size={15} />
          <span>Team ändern</span>
          <ArrowUpRight size={13} className="d26m-sub-arrow" />
          <div className="d26m-menu d26m-sub">
            {teams.map((t) => (
              <button
                key={t}
                type="button"
                className="d26m-mi"
                onClick={() => {
                  onClose();
                  team(t);
                }}
              >
                {t === row.team ? (
                  <Check size={14} />
                ) : (
                  <i className="d26m-sp" />
                )}
                <span>{t}</span>
              </button>
            ))}
            <button
              type="button"
              className="d26m-mi"
              onClick={() => {
                onClose();
                team(null);
              }}
            >
              <i className="d26m-sp" />
              <span>Anderes Team …</span>
            </button>
          </div>
        </div>
      )}
      {item(
        <Filter size={15} />,
        `Nur Team ${row.team || "ohne Team"}`,
        filter,
      )}
      <hr />
      {item(<Copy size={15} />, "Namen kopieren", copyName)}
      {item(<Link2 size={15} />, "Profil-Link kopieren", copyLink)}
    </div>
  );
}
