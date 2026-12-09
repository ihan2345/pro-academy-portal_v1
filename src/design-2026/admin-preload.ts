"use client";
// Zentrale: Daten der Kachel „Neueste Spieler“ (Archiv, Probetraining-Kinder,
// Abo-Zeiträume) startet der Server schon beim Seitenaufruf und schickt sie im
// selben Antwort-Strom mit. Hier landen sie im Zwischenspeicher unter denselben
// Schlüsseln wie useEverything, sodass die Kachel nicht selbst nachlädt.
// Fehlt ein Teil (null), lädt der Browser ihn wie bisher über die API.
import { loadCached } from "./swr";
import type { AboSpan, ArchivePlayer } from "@/lib/player-archive";

export type AdminPreload = {
  archive: Promise<ArchivePlayer[] | null>;
  trials: Promise<ArchivePlayer[] | null>;
  subscriptions: Promise<AboSpan[] | null>;
};

const fallback = async <T>(url: string): Promise<T[]> => {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(String(r.status));
  const body = (await r.json()) as { rows?: T[] };
  return body.rows ?? [];
};

const unique = <T extends { id: string }>(rows: T[]) => [
  ...new Map(rows.map((r) => [r.id, r])).values(),
];

const seeded = new WeakSet<AdminPreload>();

/** Einmal je Seitenaufruf: Server-Daten in den Zwischenspeicher hängen. */
export function seedAdminPreload(preload: AdminPreload | undefined) {
  if (!preload || seeded.has(preload)) return;
  seeded.add(preload);
  const seed = <T extends { id: string }>(
    key: string,
    promise: Promise<T[] | null>,
    url: string,
    soft = false,
  ) =>
    loadCached(`all:${key}`, async () =>
      unique(
        (await promise.catch(() => null)) ??
          (await (soft
            ? fallback<T>(url).catch(() => [] as T[])
            : fallback<T>(url))),
      ),
    ).catch(() => {
      /* failed steht im Eintrag, die Kachel zeigt ihren Fehlerzustand. */
    });
  seed("archive:0", preload.archive, "/api/player-archive");
  seed("archive:trials", preload.trials, "/api/player-archive/trials", true);
  seed(
    "archive:subscriptions",
    preload.subscriptions,
    "/api/player-archive/subscriptions",
    true,
  );
}
