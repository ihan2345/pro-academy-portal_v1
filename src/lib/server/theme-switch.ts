import "server-only";
import { serviceDb } from "./service-db";

/**
 * Hell/Dunkel-Schalter (Release 066). Nur Sichtbarkeit, keine Daten:
 * theme_switch aus → niemand; an + theme_switch_admins_only → nur echte Admins
 * (keine Lese-Rolle); an ohne Einschränkung → alle angemeldeten Benutzer.
 * Fehlende Release oder Fehler → aus.
 */
export async function themeSwitchAllowed(role: string, viewer: boolean) {
  try {
    const { data, error } = await serviceDb()
      .from("platform_features")
      .select("key,enabled")
      .in("key", ["theme_switch", "theme_switch_admins_only"]);
    if (error || !data) return false;
    const on = (key: string) =>
      data.some((row) => row.key === key && row.enabled === true);
    if (!on("theme_switch")) return false;
    // Fehlt die Zeile, gilt die vorsichtige Einstellung „nur Admins“.
    const adminsOnly =
      on("theme_switch_admins_only") ||
      !data.some((row) => row.key === "theme_switch_admins_only");
    return adminsOnly ? role === "admin" && !viewer : true;
  } catch {
    return false;
  }
}
