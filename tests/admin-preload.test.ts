import { describe, expect, it, vi } from "vitest";
import { clearCached, loadCached, peekCached } from "@/design-2026/swr";
import { seedAdminPreload } from "@/design-2026/admin-preload";

describe("Zentrale: Kachel-Daten vom Server", () => {
  it("legt Server-Daten unter den Kachel-Schlüsseln ab, ohne selbst zu laden", async () => {
    clearCached();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const span = { id: "p:1", player: "p", start: "2026-01-01", end: null };
    seedAdminPreload({
      archive: Promise.resolve([{ id: "p" } as never, { id: "p" } as never]),
      trials: Promise.resolve([]),
      subscriptions: Promise.resolve([span]),
    });
    // Die Kachel hängt sich an die laufende Ladung statt neu zu holen.
    const tile = await loadCached("all:archive:0", async () => {
      throw new Error("darf nicht laden");
    });
    expect(tile).toHaveLength(1);
    await Promise.resolve();
    expect(peekCached("all:archive:subscriptions").data).toEqual([span]);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("lädt über die API nach, wenn der Server nichts liefern konnte", async () => {
    clearCached();
    const fetch = vi.fn(async () => Response.json({ rows: [{ id: "x" }] }));
    vi.stubGlobal("fetch", fetch);
    seedAdminPreload({
      archive: Promise.resolve(null),
      trials: Promise.resolve([]),
      subscriptions: Promise.resolve([]),
    });
    const rows = await loadCached("all:archive:0", async () => []);
    expect(rows).toEqual([{ id: "x" }]);
    expect(fetch).toHaveBeenCalledWith("/api/player-archive", {
      cache: "no-store",
    });
    vi.unstubAllGlobals();
  });
});
