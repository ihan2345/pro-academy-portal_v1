"use client";
// Design 2026 · Interaktionen für die Zentrale: Verlaufskurven an den
// Zahlen-Kacheln, Wochen-Diagramm mit Fadenkreuz und Bereichsauswahl,
// Anwesenheits-Heatmap, „Abhaken“ mit Ring und Konfetti und der
// Anpassen-Modus (Kacheln verschieben und ausblenden).
// Alle Werte kommen aus den Terminen, die die Zentrale ohnehin geladen hat.
// Einzige Schreibaktion ist das Abhaken: dieselbe Anwesenheits-Funktion
// wie in der Trainingsplanung, mit Begründung und ohne Korrektur-Mail.
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Eye, GripVertical, Minus, Plus } from "lucide-react";
import type { PortalData, Training } from "@/lib/types";
import type { Attendance } from "@/lib/domain";
import { formatTime } from "@/lib/domain";
import { notify } from "./toast";

const DAY = 86400000;
export const reducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function dayStart(ms: number) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
function mondayOf(ms: number) {
  const d = new Date(dayStart(ms));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
export function isoWeek(ms: number) {
  const d = new Date(ms);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y.getTime()) / DAY + 1) / 7);
}
const ATTENDED = new Set<Attendance>(["attended_auto", "attended_manual"]);
const live = (e: Training) => e.status !== "cancelled";
const seats = (e: Training) =>
  e.participants.filter(
    (p) => !p.removed_from_event && p.status !== "cancelled",
  );

/** Gerät ohne Maus (Handy, Tablet)? Erst nach dem Laden bekannt. */
export function useCoarse() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const m = window.matchMedia?.("(hover: none)");
    if (!m) return;
    setCoarse(m.matches);
    const on = () => setCoarse(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return coarse;
}

/* ---------------- Tilt + Licht für Zahlen-Kacheln ---------------- */

/** Leichte 3D-Neigung zur Maus (nur Maus, nicht bei reduzierter Bewegung). */
export const tilt = {
  onPointerMove(e: React.PointerEvent<HTMLElement>) {
    if (e.pointerType !== "mouse" || reducedMotion()) return;
    const el = e.currentTarget;
    if (el.closest(".is-editing")) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(700px) rotateX(${y * -6}deg) rotateY(${x * 6}deg) translateY(-3px)`;
  },
  onPointerLeave(e: React.PointerEvent<HTMLElement>) {
    e.currentTarget.style.transform = "";
  },
};

/* ---------------- Verlaufskurve ---------------- */

export function Sparkline({
  values,
  labels,
  unit,
}: {
  values: number[];
  labels: string[];
  unit: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  if (values.length < 2) return null;
  const W = 200,
    H = 40;
  const min = Math.min(...values),
    max = Math.max(...values);
  const pts = values.map(
    (v, i) =>
      [
        (i / (values.length - 1)) * W,
        H - 4 - ((v - min) / (max - min || 1)) * (H - 10),
      ] as const,
  );
  const line = pts
    .map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
    .join(" ");
  const at = hover ?? values.length - 1;
  return (
    <span
      ref={box}
      className={`d26m-spark ${hover !== null ? "is-hover" : ""}`}
      onPointerMove={(e) => {
        const r = box.current!.getBoundingClientRect();
        setHover(
          Math.max(
            0,
            Math.min(
              values.length - 1,
              Math.round(
                ((e.clientX - r.left) / r.width) * (values.length - 1),
              ),
            ),
          ),
        );
      }}
      onPointerLeave={() => setHover(null)}
      aria-label={`${labels[values.length - 1]}: ${values[values.length - 1]} ${unit}`}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        <path d={`${line} L${W} ${H} L0 ${H}Z`} className="d26m-spark-fill" />
        <path d={line} className="d26m-spark-line" />
      </svg>
      <i
        className="d26m-spark-dot"
        style={{
          left: `${(pts[at][0] / W) * 100}%`,
          top: `${(pts[at][1] / H) * 100}%`,
        }}
      />
      {hover !== null ? (
        <em style={{ left: `${(pts[at][0] / W) * 100}%` }}>
          {labels[at]}: <b>{values[at].toLocaleString("de-DE")}</b> {unit}
        </em>
      ) : (
        // Touch (kein Darüberfahren): Verlauf als feste Zeile.
        <small className="d26m-spark-touch">
          {labels[0]} {values[0].toLocaleString("de-DE")} →{" "}
          {labels[values.length - 1]}{" "}
          <b>{values[values.length - 1].toLocaleString("de-DE")}</b>
        </small>
      )}
    </span>
  );
}

/** Spieler gesamt am Monatsende, letzte 12 Monate (aus dem Anlagedatum). */
export function playerTrend(players: PortalData["players"], now: number) {
  const created = players.map((p) =>
    Date.parse((p as { created_at?: string }).created_at ?? ""),
  );
  if (created.some((c) => Number.isNaN(c))) return null;
  const values: number[] = [],
    labels: string[] = [];
  const d = new Date(now);
  for (let i = 11; i >= 0; i--) {
    const end = new Date(d.getFullYear(), d.getMonth() - i + 1, 1).getTime();
    values.push(created.filter((c) => c < Math.min(end, now + 1)).length);
    labels.push(
      new Date(d.getFullYear(), d.getMonth() - i, 1).toLocaleDateString(
        "de-DE",
        { month: "short", year: i > d.getMonth() ? "2-digit" : undefined },
      ),
    );
  }
  return { values, labels };
}

/* ---------------- Wochen-Statistik (Diagramm, Kurven) ---------------- */

export type WeekStat = {
  start: number;
  label: string;
  trainings: number;
  attended: number;
};
export function weekStats(events: Training[], now: number, weeks = 12) {
  const thisMonday = mondayOf(now);
  const out: WeekStat[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = thisMonday - i * 7 * DAY;
    const inWeek = events.filter(
      (e) =>
        live(e) &&
        Date.parse(e.starts_at) >= start &&
        Date.parse(e.starts_at) < start + 7 * DAY,
    );
    out.push({
      start,
      label: `KW ${isoWeek(start)}`,
      trainings: inWeek.length,
      attended: inWeek.reduce(
        (s, e) => s + seats(e).filter((p) => ATTENDED.has(p.status)).length,
        0,
      ),
    });
  }
  return out;
}

export function WeeksChart({ stats }: { stats: WeekStat[] }) {
  const [mode, setMode] = useState<"attended" | "trainings">("attended");
  const [hover, setHover] = useState<number | null>(null);
  const [range, setRange] = useState<[number, number] | null>(null);
  const drag = useRef<number | null>(null);
  /** Touch: erster Tipp = Woche, zweiter Tipp = Bereich bis dorthin. */
  const anchor = useRef<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const values = stats.map((s) => s[mode]);
  const max = Math.max(1, ...values);
  const unit = mode === "attended" ? "Teilnahmen" : "Trainings";
  const idx = (x: number) => {
    const r = plot.current!.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        stats.length - 1,
        Math.floor(((x - r.left) / r.width) * stats.length),
      ),
    );
  };
  useEffect(() => {
    const up = () => (drag.current = null);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);
  const [a, z] = range ? [Math.min(...range), Math.max(...range)] : [0, 0];
  const sum = range ? values.slice(a, z + 1).reduce((s, v) => s + v, 0) : 0;
  const prevSum =
    range && a - (z - a + 1) >= 0
      ? values.slice(a - (z - a + 1), a).reduce((s, v) => s + v, 0)
      : null;
  const h = hover ?? -1;
  const touchHint = useCoarse();
  return (
    <section className="d26-card d26m-chart">
      <div className="d26-card-head">
        <h3>{unit} · 12 Wochen</h3>
        <div className="d26-segments is-small" role="tablist">
          {(
            [
              ["attended", "Teilnahmen"],
              ["trainings", "Trainings"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={mode === v}
              className={mode === v ? "is-active" : ""}
              onClick={() => {
                setMode(v);
                setRange(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className={`d26m-chart-pill ${range ? "is-on" : ""}`}>
        {range ? (
          <>
            {stats[a].label} – {stats[z].label}:{" "}
            <b>
              {sum} {unit}
            </b>{" "}
            · Ø{" "}
            {(sum / (z - a + 1)).toLocaleString("de-DE", {
              maximumFractionDigits: 1,
            })}
            /Woche
            {prevSum !== null && (
              <>
                {" "}
                · {sum >= prevSum ? "▲" : "▼"} {Math.abs(sum - prevSum)} zum
                Zeitraum davor
              </>
            )}
          </>
        ) : touchHint ? (
          "Woche antippen · zweite Woche antippen für die Summe dazwischen"
        ) : (
          "Mit der Maus darüberfahren · Bereich ziehen für Summe · Doppelklick setzt zurück"
        )}
      </p>
      <div
        ref={plot}
        className="d26m-chart-plot"
        onPointerMove={(e) => {
          const i = idx(e.clientX);
          setHover(i);
          if (drag.current !== null) setRange([drag.current, i]);
        }}
        onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse") return;
          drag.current = idx(e.clientX);
          anchor.current = null;
          setRange(null);
        }}
        onPointerUp={(e) => {
          if (e.pointerType === "mouse") return;
          const i = idx(e.clientX);
          if (range || anchor.current === null) {
            setRange(null);
            anchor.current = i;
            setHover(i);
          } else if (anchor.current === i) {
            anchor.current = null;
            setHover(null);
          } else {
            setRange([anchor.current, i]);
            anchor.current = null;
          }
        }}
        onDoubleClick={() => setRange(null)}
      >
        {stats.map((s, i) => (
          <span
            key={s.start}
            className={[
              "d26m-chart-bar",
              range && i >= a && i <= z ? "is-sel" : "",
              !range && hover !== null && i !== h ? "is-dim" : "",
            ].join(" ")}
          >
            <i
              style={{
                height: `${(values[i] / max) * 100}%`,
                animationDelay: `${i * 30}ms`,
              }}
            />
          </span>
        ))}
        {hover !== null && (
          <>
            <b
              className="d26m-chart-cross"
              style={{ left: `${((h + 0.5) / stats.length) * 100}%` }}
            />
            {!range && (
              <em
                className="d26m-chart-tip"
                style={{
                  left: `${Math.min(84, Math.max(16, ((h + 0.5) / stats.length) * 100))}%`,
                }}
              >
                {stats[h].label}
                <b>
                  {values[h]} {unit}
                </b>
                {h > 0 && (
                  <small>
                    {values[h] >= values[h - 1] ? "▲" : "▼"}{" "}
                    {Math.abs(values[h] - values[h - 1])} zur Vorwoche
                  </small>
                )}
              </em>
            )}
          </>
        )}
      </div>
      <div className="d26m-chart-x" aria-hidden>
        {stats.map((s, i) => (
          <span key={s.start}>{i % 2 ? "" : s.label}</span>
        ))}
      </div>
    </section>
  );
}

/* ---------------- Heatmap ---------------- */

export function AttendanceHeatmap({
  events,
  now,
}: {
  events: Training[];
  now: number;
}) {
  const weeks = 12;
  const first = mondayOf(now) - (weeks - 1) * 7 * DAY;
  const cells = useMemo(() => {
    const byDay = new Map<number, { yes: number; all: number; n: number }>();
    for (const e of events) {
      const t = Date.parse(e.starts_at);
      if (!live(e) || t < first || Date.parse(e.ends_at) > now) continue;
      const k = dayStart(t);
      const v = byDay.get(k) ?? { yes: 0, all: 0, n: 0 };
      const s = seats(e);
      v.n += 1;
      v.all += s.length;
      v.yes += s.filter((p) => ATTENDED.has(p.status)).length;
      byDay.set(k, v);
    }
    return byDay;
  }, [events, first, now]);
  const days = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const [picked, setPicked] = useState<string | null>(null);
  const all = [...cells.values()].reduce(
    (s, v) => ({ yes: s.yes + v.yes, all: s.all + v.all }),
    { yes: 0, all: 0 },
  );
  return (
    <section className="d26-card d26m-heat-card">
      <div className="d26-card-head">
        <h3>Anwesenheit · 12 Wochen</h3>
        <span>
          {all.all ? `Ø ${Math.round((all.yes / all.all) * 100)} %` : "–"}
        </span>
      </div>
      <div className="d26m-heat">
        <div className="d26m-heat-days" aria-hidden>
          {days.map((d) => (
            <small key={d}>{d}</small>
          ))}
        </div>
        <div className="d26m-heat-grid">
          {Array.from({ length: weeks }, (_, w) =>
            days.map((d, di) => {
              const ms = first + (w * 7 + di) * DAY;
              const v = cells.get(dayStart(ms));
              const future = ms > now;
              const rate = v && v.all ? v.yes / v.all : null;
              const date = new Date(ms).toLocaleDateString("de-DE", {
                day: "numeric",
                month: "numeric",
              });
              const tip = future
                ? `${d}, ${date} · noch offen`
                : !v
                  ? `${d}, ${date} · kein Training`
                  : `${d}, ${date} · ${rate === null ? "ohne Teilnehmer" : `${Math.round(rate * 100)} % anwesend`} · ${v.n} ${v.n === 1 ? "Training" : "Trainings"}`;
              return (
                <i
                  key={ms}
                  data-tip={tip}
                  aria-label={tip}
                  role="button"
                  tabIndex={-1}
                  onClick={() => setPicked(tip)}
                  className={`${future ? "is-future" : !v ? "is-empty" : ""} ${picked === tip ? "is-picked" : ""}`}
                  style={{
                    gridColumn: w + 1,
                    gridRow: di + 1,
                    ...(rate !== null
                      ? { ["--a" as string]: (0.15 + rate * 0.85).toFixed(2) }
                      : {}),
                  }}
                />
              );
            }),
          )}
        </div>
      </div>
      <p className="d26m-heat-info" aria-live="polite">
        {picked ?? "Tag antippen oder mit der Maus darüberfahren"}
      </p>
      <div className="d26m-heat-legend" aria-hidden>
        <small>weniger</small>
        {[0.2, 0.45, 0.7, 1].map((a) => (
          <i key={a} style={{ ["--a" as string]: a }} />
        ))}
        <small>mehr anwesend</small>
      </div>
    </section>
  );
}

/* ---------------- Abhaken mit Ring und Konfetti ---------------- */

export function confetti(from: Element | null) {
  if (!from || reducedMotion()) return;
  const r = from.getBoundingClientRect();
  const colors = ["#D2FF00", "#6000FF", "#8b53fe", "#ff9500", "#34c759"];
  for (let i = 0; i < 60; i++) {
    const p = document.createElement("i");
    p.className = "d26m-confetti";
    p.style.background = colors[i % colors.length];
    p.style.left = `${r.left + r.width / 2}px`;
    p.style.top = `${r.top + r.height / 2}px`;
    document.body.append(p);
    const a = Math.random() * Math.PI * 2,
      v = 4 + Math.random() * 7;
    let x = 0,
      y = 0,
      vx = Math.cos(a) * v,
      vy = Math.sin(a) * v - 5,
      rot = 0,
      life = 0;
    const step = () => {
      life++;
      vy += 0.25;
      x += vx;
      y += vy;
      rot += 12;
      p.style.transform = `translate(${x}px, ${y}px) rotate(${rot}deg)`;
      p.style.opacity = String(1 - life / 90);
      if (life < 90) requestAnimationFrame(step);
      else p.remove();
    };
    requestAnimationFrame(step);
  }
}

async function setAttendance(
  participant: string,
  next: Attendance,
  reason: string,
) {
  const res = await fetch("/api/team/attendance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      participant,
      new_status: next,
      reason,
      send_correction: false,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Anwesenheit nicht gespeichert.");
}

export function AttendanceTile({
  data,
  now,
  playerName,
}: {
  data: PortalData;
  now: number;
  playerName: (id: string) => string;
}) {
  // Bestätigen geht erst nach Trainingsende (Regel der Datenbank). Daher:
  // zuerst vergangene Termine mit offenen Teilnehmern, sonst die heutigen.
  const choices = useMemo(() => {
    const ended = data.events
      .filter(
        (e) =>
          live(e) &&
          Date.parse(e.ends_at) <= now &&
          seats(e).some((p) => p.status === "planned"),
      )
      .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
      .slice(0, 4);
    if (ended.length) return { kind: "open" as const, events: ended };
    return {
      kind: "today" as const,
      events: data.events
        .filter(
          (e) => live(e) && dayStart(Date.parse(e.starts_at)) === dayStart(now),
        )
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
    };
    // Nur bei neuen Daten neu wählen, nicht bei jedem Abhaken.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.events, Math.floor(now / 60000)]);
  const [picked, setPicked] = useState<string | undefined>();
  const event =
    choices.events.find((e) => e.id === picked) ?? choices.events[0];
  const [over, setOver] = useState<Record<string, Attendance>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const ring = useRef<SVGCircleElement>(null);
  const status = (p: Training["participants"][number]) =>
    over[p.id] ?? p.status;
  const list = event ? seats(event) : [];
  const done = list.filter((p) => ATTENDED.has(status(p))).length;
  const open = event ? Date.parse(event.ends_at) <= now : false;
  const canEdit = !data.read_only && open;
  async function toggle(p: Training["participants"][number]) {
    const cur = status(p);
    if (!canEdit || busy || !["planned", "attended_manual"].includes(cur))
      return;
    const next: Attendance = cur === "planned" ? "attended_manual" : "planned";
    const name = playerName(p.player_id) || "Spieler";
    setBusy(p.id);
    setOver((o) => ({ ...o, [p.id]: next }));
    try {
      await setAttendance(
        p.id,
        next,
        next === "planned"
          ? "In der Zentrale wieder geöffnet"
          : "In der Zentrale abgehakt",
      );
      const all =
        next === "attended_manual" &&
        list.every((q) => q.id === p.id || ATTENDED.has(status(q)));
      if (all) confetti(ring.current);
      notify(
        `${name} ${next === "planned" ? "wieder offen" : "als anwesend markiert"}`,
        async () => {
          await setAttendance(p.id, cur, "Rückgängig in der Zentrale");
          setOver((o) => ({ ...o, [p.id]: cur }));
        },
      );
    } catch (e) {
      setOver((o) => ({ ...o, [p.id]: cur }));
      notify(e instanceof Error ? e.message : "Nicht gespeichert.");
    } finally {
      setBusy(null);
    }
  }
  const C = 2 * Math.PI * 26;
  return (
    <section className="d26-card d26m-att">
      <div className="d26-card-head">
        <h3>Anwesenheit abhaken</h3>
        {choices.events.length > 1 && (
          <div className="d26m-att-pick">
            {choices.events.map((e) => (
              <button
                key={e.id}
                type="button"
                className={e.id === event?.id ? "is-on" : ""}
                onClick={() => setPicked(e.id)}
              >
                {choices.kind === "open"
                  ? new Date(e.starts_at).toLocaleDateString("de-DE", {
                      day: "numeric",
                      month: "numeric",
                    })
                  : formatTime(e.starts_at)}
              </button>
            ))}
          </div>
        )}
      </div>
      {!event ? (
        <p className="d26-empty">
          Alles bestätigt – und heute ist kein Training geplant.
        </p>
      ) : (
        <>
          <div className="d26m-att-head">
            <svg viewBox="0 0 64 64" className="d26m-ring" aria-hidden>
              <circle cx="32" cy="32" r="26" className="d26m-ring-bg" />
              <circle
                ref={ring}
                cx="32"
                cy="32"
                r="26"
                className="d26m-ring-fg"
                strokeDasharray={C}
                strokeDashoffset={C - (C * done) / Math.max(1, list.length)}
              />
            </svg>
            <b className="d26m-ring-txt">
              {done}/{list.length}
            </b>
            <div>
              <b>{event.title}</b>
              <small>
                {new Date(event.starts_at).toLocaleDateString("de-DE", {
                  weekday: "short",
                  day: "numeric",
                  month: "numeric",
                })}{" "}
                · {formatTime(event.starts_at)} · {event.location_name}
              </small>
              {!open && <small>Abhaken nach Trainingsende</small>}
              {data.read_only && <small>Nur lesen</small>}
            </div>
          </div>
          <ul className="d26m-att-list">
            {list.map((p) => {
              const s = status(p);
              const on = ATTENDED.has(s);
              const fixed = !["planned", "attended_manual"].includes(s);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`${on ? "is-done" : ""} ${busy === p.id ? "is-busy" : ""}`}
                    disabled={!canEdit || fixed}
                    aria-pressed={on}
                    onClick={() => void toggle(p)}
                  >
                    <span className="d26m-check" aria-hidden>
                      <Check size={14} strokeWidth={3} />
                    </span>
                    <b>{playerName(p.player_id) || "Spieler"}</b>
                    {fixed && !on && (
                      <small>
                        {s === "excused"
                          ? "Entschuldigt"
                          : s === "absent"
                            ? "Gefehlt"
                            : ""}
                      </small>
                    )}
                    {s === "attended_auto" && <small>Automatisch</small>}
                  </button>
                </li>
              );
            })}
            {!list.length && <li className="d26-empty">Keine Teilnehmer.</li>}
          </ul>
        </>
      )}
    </section>
  );
}

/* ---------------- Anpassen-Modus ---------------- */

export type TileDef = {
  id: string;
  label: string;
  span: string;
  node: ReactNode;
};
const LAYOUT_KEY = "d26-zentrale-layout-v1";

export function useTileLayout(ids: string[]) {
  const [order, setOrder] = useState<string[]>(ids);
  const [hidden, setHidden] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null");
      if (s?.order) {
        const known = (s.order as string[]).filter((id) => ids.includes(id));
        setOrder([...known, ...ids.filter((id) => !known.includes(id))]);
        setHidden((s.hidden as string[]).filter((id) => ids.includes(id)));
      }
    } catch {}
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ order, hidden }));
    } catch {}
  }, [order, hidden]);
  return {
    order,
    hidden,
    editing,
    setEditing,
    move(id: string, before: string) {
      setOrder((o) => {
        const from = o.indexOf(id),
          to = o.indexOf(before);
        if (from < 0 || to < 0 || from === to) return o;
        const next = o.filter((x) => x !== id);
        next.splice(next.indexOf(before) + (from < to ? 1 : 0), 0, id);
        return next;
      });
    },
    hide: (id: string) => setHidden((h) => [...h, id]),
    show: (id: string) => setHidden((h) => h.filter((x) => x !== id)),
    reset() {
      setOrder(ids);
      setHidden([]);
    },
  };
}

export function TileGrid({
  tiles,
  layout,
}: {
  tiles: TileDef[];
  layout: ReturnType<typeof useTileLayout>;
}) {
  const refs = useRef(new Map<string, HTMLDivElement>());
  const before = useRef<Map<string, DOMRect> | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const snapshot = () =>
    (before.current = new Map(
      [...refs.current].map(([id, el]) => [id, el.getBoundingClientRect()]),
    ));
  useLayoutEffect(() => {
    const first = before.current;
    before.current = null;
    if (!first || reducedMotion()) return;
    for (const [id, el] of refs.current) {
      const f = first.get(id);
      if (!f) continue;
      const l = el.getBoundingClientRect();
      if (Math.abs(f.left - l.left) + Math.abs(f.top - l.top) < 1) continue;
      el.animate(
        [
          { transform: `translate(${f.left - l.left}px, ${f.top - l.top}px)` },
          { transform: "none" },
        ],
        { duration: 400, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
    }
  }, [layout.order, layout.hidden]);
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const shown = layout.order.filter(
    (id) => byId.has(id) && !layout.hidden.includes(id),
  );
  const { editing } = layout;
  return (
    <>
      <div className={`d26-bento d26m-grid ${editing ? "is-editing" : ""}`}>
        {shown.map((id, i) => {
          const t = byId.get(id)!;
          return (
            <div
              key={id}
              ref={(el) => {
                if (el) refs.current.set(id, el);
                else refs.current.delete(id);
              }}
              className={[
                "d26m-slot",
                `span-${t.span}`,
                drag === id ? "is-dragging" : "",
                over === id && drag !== id ? "is-drop" : "",
              ].join(" ")}
              style={{ ["--i" as string]: i % 4 }}
              draggable={editing}
              onDragStart={(e) => {
                setDrag(id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => {
                setDrag(null);
                setOver(null);
              }}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                setOver(id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (drag && drag !== id) {
                  snapshot();
                  layout.move(drag, id);
                }
                setDrag(null);
                setOver(null);
              }}
            >
              {editing && (
                <>
                  <button
                    type="button"
                    className="d26m-slot-rm"
                    aria-label={`${t.label} ausblenden`}
                    onClick={() => {
                      snapshot();
                      layout.hide(id);
                      notify(`„${t.label}“ ausgeblendet`, () => {
                        snapshot();
                        layout.show(id);
                      });
                    }}
                  >
                    <Minus size={14} strokeWidth={3} />
                  </button>
                  <span className="d26m-slot-grip" aria-hidden>
                    <GripVertical size={14} />
                    {t.label}
                  </span>
                  {/* Tastatur: Kachel nach vorne / hinten schieben. */}
                  <span className="d26m-slot-keys">
                    <button
                      type="button"
                      aria-label={`${t.label} nach vorne`}
                      disabled={i === 0}
                      onClick={() => {
                        snapshot();
                        layout.move(id, shown[i - 1]);
                      }}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      aria-label={`${t.label} nach hinten`}
                      disabled={i === shown.length - 1}
                      onClick={() => {
                        snapshot();
                        layout.move(id, shown[i + 1]);
                      }}
                    >
                      →
                    </button>
                  </span>
                </>
              )}
              {t.node}
            </div>
          );
        })}
      </div>
      {(editing || layout.hidden.length > 0) && (
        <div className="d26m-hidden-bar">
          {layout.hidden.length > 0 ? (
            <>
              <Eye size={14} /> Ausgeblendet:
              {layout.hidden
                .filter((id) => byId.has(id))
                .map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="d26-chip"
                    onClick={() => {
                      snapshot();
                      layout.show(id);
                    }}
                  >
                    <Plus size={12} /> {byId.get(id)!.label}
                  </button>
                ))}
            </>
          ) : (
            <span>Ziehen zum Umsortieren, „–“ zum Ausblenden.</span>
          )}
          {editing && (
            <button
              type="button"
              className="d26m-hidden-reset"
              onClick={() => {
                snapshot();
                layout.reset();
              }}
            >
              Standard wiederherstellen
            </button>
          )}
        </div>
      )}
    </>
  );
}
