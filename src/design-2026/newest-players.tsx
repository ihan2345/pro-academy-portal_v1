"use client";
// Design 2026: große Kachel „Neueste Spieler“ auf der Zentrale.
// „Neu“ heißt: Das Kind ist in diesem Zeitraum im Portal erfasst worden.
// Das sind alle Spielerprofile (players.created_at, egal ob Registrierung,
// Camp, Admin oder übernommenes Probetraining, archivierte zählen mit) und
// zusätzlich die Probetraining-Kinder ohne Spielerprofil (trial_players, über
// trial_player_id verknüpft). Der Schalter „Alle / Abonnenten“ zeigt nur Kinder
// mit laufendem Abo. Balken sind nach Status gestapelt, Klick auf einen Balken
// öffnet die Kinder dieses Zeitfensters mit den Statusfarben des Archivs.
// Unter der Nulllinie (mittig) stehen Kündigungen: Kinder, deren Abo in
// diesem Zeitfenster geendet hat. Die Linie zeigt, wie viele Kinder zum Ende
// des Zeitfensters ein Abo hatten (eigene Skala, Wert rechts am Linienende).
import { useState } from "react";
import { ArrowRight, ChevronRight, UserPlus } from "lucide-react";
import Link from "next/link";
import { CountUp, Sheet } from "./ui";
import { PlayerArchive, archiveTone } from "./player-archive";
import { json, useEverything } from "./people-heads";
import { formatDate } from "@/lib/domain";
import type {
  AboSpan,
  ArchivePage,
  ArchivePlayer,
  ArchiveStatus,
} from "@/lib/player-archive";

type Span = "today" | "7" | "30";
type Audience = "all" | "abo";
type Bucket = {
  key: string;
  start: number;
  end: number;
  rows: ArchivePlayer[];
  label: string;
  tick: string;
  /** Kinder, deren Abo in diesem Zeitfenster geendet hat. */
  ended: string[];
  /** Kinder mit Abo am Ende des Zeitfensters (null = Zukunft). */
  subscribers: number | null;
};

// Stapelreihenfolge von unten nach oben.
const STACK: { status: ArchiveStatus; label: string }[] = [
  { status: "abo", label: "Abo" },
  { status: "trial", label: "Probetraining" },
  { status: "camp", label: "Camp" },
  { status: "inactive", label: "Ohne Abo" },
];

const dayStart = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate());
const longDay = (d: Date) =>
  d.toLocaleDateString("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
const ends = (n: number) => `${n} ${n === 1 ? "Kündigung" : "Kündigungen"}`;
const people = (n: number, audience: Audience = "all") =>
  audience === "abo"
    ? `${n} ${n === 1 ? "neuer Abonnent" : "neue Abonnenten"}`
    : `${n} ${n === 1 ? "neuer Spieler" : "neue Spieler"}`;

type Window = Omit<Bucket, "ended" | "subscribers">;

function withSubscriptions(list: Window[], spans: AboSpan[]): Bucket[] {
  const now = Date.now();
  const parsed = spans.map((s) => ({
    player: s.player,
    start: Date.parse(s.start),
    end: s.end ? Date.parse(s.end) : Infinity,
  }));
  return list.map((b) => {
    const at = Math.min(b.end, now);
    return {
      ...b,
      ended: [
        ...new Set(
          parsed
            .filter((s) => s.end >= b.start && s.end < b.end && s.end <= now)
            .map((s) => s.player),
        ),
      ],
      subscribers:
        b.start > now
          ? null
          : new Set(
              parsed
                .filter((s) => s.start <= at && s.end > at)
                .map((s) => s.player),
            ).size,
    };
  });
}

function buckets(rows: ArchivePlayer[], span: Span): Window[] {
  const today = dayStart(new Date());
  const created = rows
    .filter((r) => r.created)
    .map((r) => ({ r, t: Date.parse(r.created) }));
  const take = (start: number, end: number) =>
    created
      .filter(({ t }) => t >= start && t < end)
      .sort((a, b) => b.t - a.t)
      .map(({ r }) => r);
  if (span === "today") {
    // Heute: zwölf Zwei-Stunden-Fenster, damit der Tag nicht nur ein Balken ist.
    return Array.from({ length: 12 }, (_, i) => {
      const start = today.getTime() + i * 2 * 3600000;
      const end = start + 2 * 3600000;
      return {
        key: `h${i}`,
        start,
        end,
        rows: take(start, end),
        label: `${String(i * 2).padStart(2, "0")}–${String(i * 2 + 2).padStart(2, "0")} Uhr`,
        tick: i % 2 === 0 ? `${i * 2}` : "",
      };
    });
  }
  const days = span === "7" ? 7 : 30;
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (days - 1 - i));
    const start = d.getTime();
    const next = new Date(d);
    next.setDate(next.getDate() + 1);
    return {
      key: d.toISOString(),
      start,
      end: next.getTime(),
      rows: take(start, next.getTime()),
      label: longDay(d),
      tick:
        days === 7
          ? d.toLocaleDateString("de-DE", { weekday: "short" })
          : i % 5 === 4 || i === days - 1
            ? String(d.getDate())
            : "",
    };
  });
}

const newestFirst = (list: Window[]) =>
  list
    .flatMap((b) => b.rows)
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created));

function initials(r: ArchivePlayer) {
  return [r.first_name, r.last_name]
    .map((w) => (w ?? "").trim().charAt(0).toUpperCase())
    .join("");
}
function badge(r: ArchivePlayer) {
  if (r.status === "abo") return r.products[0] ?? "Abo";
  if (r.status === "trial") return "Probetraining";
  if (r.status === "camp") return "Camp";
  return r.archived ? "Archiviert" : "Ohne Abo";
}
function when(iso: string) {
  const t = Date.parse(iso),
    today = dayStart(new Date()).getTime();
  const time = new Date(t).toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (t >= today) return `Heute, ${time}`;
  if (t >= today - 86400000) return `Gestern, ${time}`;
  return formatDate(iso, { weekday: "short", day: "numeric", month: "short" });
}

export function NewestPlayersTile({ base = "/admin" }: { base?: string }) {
  const [span, setSpan] = useState<Span>("7");
  const [audience, setAudience] = useState<Audience>("all");
  const [open, setOpen] = useState<{
    title: string;
    eyebrow: string;
    rows: ArchivePlayer[];
  } | null>(null);
  // Gleicher Schlüssel wie das Archiv der Spielerprofile: teilt den Tab-Cache.
  const archive = useEverything<ArchivePlayer>(
    "archive:0",
    async (signal) =>
      ((await json("/api/player-archive", signal)) as ArchivePage).rows,
  );
  // Probetraining-Kinder ohne Spielerprofil. Fehlt der Endpunkt oder schlägt
  // er fehl, zählt die Kachel wie bisher nur Spielerprofile.
  const trials = useEverything<ArchivePlayer>("archive:trials", (signal) =>
    json("/api/player-archive/trials", signal)
      .then((r) => (r as { rows: ArchivePlayer[] }).rows ?? [])
      .catch(() => []),
  );
  // Abo-Zeiträume je Kind (Kündigungen + Abonnenten-Linie). Fehlt der
  // Endpunkt, zeigt die Kachel nur die Balken wie bisher.
  const timeline = useEverything<AboSpan>("archive:subscriptions", (signal) =>
    json("/api/player-archive/subscriptions", signal)
      .then((r) => (r as { rows: AboSpan[] }).rows ?? [])
      .catch(() => []),
  );
  const loaded = !!archive.rows;
  const byId = new Map((archive.rows ?? []).map((r) => [r.id, r]));
  const everyone = [...(archive.rows ?? []), ...(trials.rows ?? [])];
  const pool =
    audience === "abo" ? everyone.filter((r) => r.status === "abo") : everyone;
  const list = withSubscriptions(buckets(pool, span), timeline.rows ?? []);
  const all = newestFirst(list);
  const total = all.length;
  const hasLine = (timeline.rows?.length ?? 0) > 0;
  const endedTotal = list.reduce((n, b) => n + b.ended.length, 0);
  // Gleiche Skala oben und unten, die Nulllinie liegt genau in der Mitte.
  const max = Math.max(
    1,
    ...list.map((b) => Math.max(b.rows.length, b.ended.length)),
  );
  // Abonnenten-Linie: eigene Skala zwischen kleinstem und größtem Wert.
  const points = list
    .map((b, i) => ({ i, v: b.subscribers }))
    .filter((p): p is { i: number; v: number } => p.v !== null);
  const lo = Math.min(...points.map((p) => p.v)),
    hi = Math.max(...points.map((p) => p.v));
  // Etwas Luft unter dem kleinsten Wert, damit kleine Schwankungen nicht
  // übertrieben wirken; die Linie bleibt zwischen 8 und 72 % der Höhe.
  const floor = lo - Math.max(2, (hi - lo) * 0.6);
  const yOf = (v: number) =>
    hi === lo ? 30 : 8 + ((hi - v) / (hi - floor)) * 64;
  const xOf = (i: number) => ((i + 0.5) / list.length) * 100;
  const last = points.at(-1);
  const now = Date.now();
  const spanLabel =
    span === "today"
      ? "Heute"
      : span === "7"
        ? "Letzte 7 Tage"
        : "Letzte 30 Tage";
  const split = STACK.map((s) => ({
    ...s,
    count: all.filter((r) => r.status === s.status).length,
  })).filter((s) => s.count > 0);
  const openList = (title: string, rows: ArchivePlayer[]) =>
    setOpen({ title, eyebrow: people(rows.length, audience), rows });
  const endedRows = (b: Bucket) =>
    b.ended.map((id) => byId.get(id)).filter((r): r is ArchivePlayer => !!r);
  const openBucket = (b: Bucket) => {
    if (span === "today") {
      const gone = list.flatMap(endedRows);
      return setOpen({
        title: longDay(new Date(b.start)),
        eyebrow: [
          people(all.length, audience),
          gone.length && ends(gone.length),
        ]
          .filter(Boolean)
          .join(" · "),
        rows: [...all, ...gone],
      });
    }
    const gone = endedRows(b);
    setOpen({
      title: b.label,
      eyebrow: [
        b.rows.length || !b.ended.length ? people(b.rows.length, audience) : "",
        b.ended.length ? ends(b.ended.length) : "",
      ]
        .filter(Boolean)
        .join(" · "),
      rows: [...b.rows, ...gone],
    });
  };
  return (
    <section
      className={`d26-card d26-span-2 d26-newest is-span-${span} is-${audience}`}
    >
      <div className="d26-card-head">
        <h3>
          <UserPlus size={18} /> Neueste Spieler
        </h3>
        <div className="d26-segments is-small" role="tablist">
          {(
            [
              ["today", "Heute", "Heute"],
              ["7", "7 Tage", "7 T"],
              ["30", "30 Tage", "30 T"],
            ] as const
          ).map(([v, label, short]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={span === v}
              aria-label={label}
              className={span === v ? "is-active" : ""}
              onClick={() => setSpan(v)}
            >
              <span className="is-long">{label}</span>
              <span className="is-short">{short}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="d26-newest-summary">
        <button
          type="button"
          className="d26-newest-total"
          disabled={!total}
          onClick={() => openList(spanLabel, all)}
        >
          <b>{loaded ? <CountUp value={total} /> : "…"}</b>
          <span>
            {audience === "abo" ? "Neue Abonnenten" : "Neue Spieler"} ·{" "}
            {spanLabel} <ChevronRight size={13} />
          </span>
        </button>
        <div
          className="d26-newest-switch"
          role="radiogroup"
          aria-label="Welche Spieler zählen"
        >
          {(
            [
              ["all", "Alle"],
              ["abo", "Abonnenten"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={audience === v}
              className={audience === v ? "is-active" : ""}
              onClick={() => setAudience(v)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ul className="d26-newest-legend" aria-label="Aufteilung nach Status">
        {audience === "all" &&
          (split.length ? (
            split.map((s) => (
              <li key={s.status} className={`is-${s.status}`}>
                <i aria-hidden="true" />
                {s.label} <b>{s.count}</b>
              </li>
            ))
          ) : (
            <li className="is-empty">Noch niemand in diesem Zeitraum</li>
          ))}
        {hasLine && (
          <li className="is-ended">
            <i aria-hidden="true" />
            Gekündigt <b>{endedTotal}</b>
          </li>
        )}
        {hasLine && last && (
          <li className="is-line">
            <i aria-hidden="true" />
            Abonnenten <b>{last.v}</b>
          </li>
        )}
      </ul>

      <div
        className={`d26-newest-chart ${hasLine ? "has-line" : ""}`}
        key={`${span}-${audience}`}
        style={{ ["--nw-cols" as string]: list.length }}
      >
        <div className="d26-newest-plot">
          <div className="d26-newest-bars">
            {list.map((b) => {
              const n = b.rows.length,
                c = b.ended.length;
              const current = now >= b.start && now < b.end;
              const tip = [
                `${b.label}: ${people(n, audience)}`,
                c ? ends(c) : "",
                b.subscribers !== null && hasLine
                  ? `${b.subscribers} Abonnenten`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  type="button"
                  key={b.key}
                  disabled={!n && !c}
                  data-tip={tip}
                  aria-label={tip}
                  className={`${current ? "is-today" : ""} ${n ? "has-value" : ""}`}
                  onClick={() => openBucket(b)}
                >
                  <span className="d26-newest-up">
                    <i style={{ height: `${(n / max) * 100}%` }}>
                      {STACK.map((s) => {
                        const part = b.rows.filter(
                          (r) => r.status === s.status,
                        ).length;
                        return part ? (
                          <span
                            key={s.status}
                            className={`is-${s.status}`}
                            style={{ flexGrow: part }}
                          />
                        ) : null;
                      })}
                      {n > 0 && span !== "30" && <em>{n}</em>}
                    </i>
                  </span>
                  <span className="d26-newest-down">
                    {c > 0 && (
                      <i
                        className="is-ended"
                        style={{ height: `${(c / max) * 100}%` }}
                      >
                        {span !== "30" && <em>−{c}</em>}
                      </i>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          {hasLine && points.length > 1 && (
            <svg
              className="d26-newest-line"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <polyline
                points={points.map((p) => `${xOf(p.i)},${yOf(p.v)}`).join(" ")}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
          {hasLine && last && (
            <span
              className="d26-newest-line-end"
              style={{ left: `${xOf(last.i)}%`, top: `${yOf(last.v)}%` }}
              aria-hidden="true"
            >
              <b>{last.v}</b>
            </span>
          )}
        </div>
        <div className="d26-newest-ticks" aria-hidden="true">
          {list.map((b) => (
            <small key={b.key}>{b.tick}</small>
          ))}
        </div>
      </div>

      <div className="d26-newest-recent">
        <h4>Zuletzt dazugekommen</h4>
        {all.length ? (
          <ol>
            {all.slice(0, 3).map((r) => (
              <li key={r.id}>
                <a
                  className={archiveTone(r)}
                  href={
                    r.trialOnly
                      ? `${base}/probetraining`
                      : `${base}/spieler/${r.id}`
                  }
                >
                  <span className="d26-newest-avatar" aria-hidden="true">
                    {initials(r)}
                  </span>
                  <span className="d26-newest-who">
                    <b>{r.name}</b>
                    <small>
                      {[when(r.created), r.age].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                  <span className="d26-newest-pill">{badge(r)}</span>
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <p className="d26-empty">
            {loaded
              ? audience === "abo"
                ? "Keine neuen Abonnenten in diesem Zeitraum."
                : "Keine neuen Spieler in diesem Zeitraum."
              : "Wird geladen …"}
          </p>
        )}
      </div>

      <Sheet
        open={!!open}
        onClose={() => setOpen(null)}
        eyebrow={open?.eyebrow}
        title={open?.title ?? ""}
        footer={
          <Link href={`${base}/spielerprofile`} className="d26-btn is-primary">
            Alle Spieler <ArrowRight size={16} />
          </Link>
        }
      >
        {open && <PlayerArchive rows={open.rows} failed={false} base={base} />}
      </Sheet>
    </section>
  );
}
