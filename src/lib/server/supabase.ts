import "server-only";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { required } from "./config";
import { trialFeatureEnabled } from "../trials/feature";
import { serviceDb } from "./service-db";
import { enterViewer, readOnlyDb, type Viewer } from "./viewer";
export { serviceDb };
export async function sessionDb() {
  const store = await cookies();
  return createServerClient(
    required("NEXT_PUBLIC_SUPABASE_URL"),
    required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    {
      cookies: {
        getAll: () => store.getAll(),
        setAll(values) {
          try {
            values.forEach(({ name, value, options }) =>
              store.set(name, value, options),
            );
          } catch {
            /* Server components cannot refresh cookies; route handlers can. */
          }
        },
      },
    },
  );
}
/**
 * Angemeldete Person + Rolle. Innerhalb EINES Seitenaufrufs (Server-Rendering)
 * wird das Ergebnis gemerkt, damit Seite, Camp-Prüfung usw. die Anmeldung
 * nicht mehrfach beim Supabase-Server nachfragen. API-Routen rufen weiterhin
 * jedes Mal frisch ab (React-cache wirkt dort nicht).
 */
export const sessionUser = cache(loadSessionUser);
async function loadSessionUser() {
  const db = await sessionDb();
  // Anmeldung prüfen und gleichzeitig Rolle + Probetraining-Schalter holen.
  // Rolle und Schalter werden nur verwendet, wenn die Anmeldung gültig ist;
  // die Rolle rechnet die Datenbank selbst aus dem geprüften Login-Token.
  const [auth, role, trialEnabled] = await Promise.all([
    db.auth.getUser(),
    db.rpc("current_role"),
    trialFeatureEnabled(),
  ]);
  const {
    data: { user },
    error,
  } = auth;
  if (error || !user) return null;
  const { data: profile } = await db
    .from("profiles")
    .select("role,full_name")
    .eq("id", user.id)
    .single();
  const effectiveRole = role.data;
  if (effectiveRole === "viewer") {
    // Lese-Rolle (Release 061): eigene DB-Rechte hat sie keine. Gelesen wird
    // serverseitig schreibgeschützt; Antworten werden vor dem Browser gekürzt.
    const access = await db
      .from("viewer_access")
      .select("clear_names,active,display_name")
      .eq("id", user.id)
      .maybeSingle();
    if (access.error || !access.data?.active) return null;
    const viewer: Viewer = { clearNames: !!access.data.clear_names };
    enterViewer(viewer);
    return {
      trialEnabled,
      customerStatus: "none" as const,
      db: readOnlyDb(serviceDb(), db.auth, viewer.clearNames),
      user,
      role: "admin" as const,
      viewer: viewer as Viewer | undefined,
      name: access.data.display_name || profile?.full_name || "",
    };
  }
  let customerStatus: "none" | "trial" | "mixed" | "subscriber" = "none";
  if (
    effectiveRole === "parent" &&
    process.env.TRIAL_TRAINING_ENABLED === "true"
  ) {
    const result = await db.rpc("trial_account_state");
    if (
      result.error ||
      !["none", "trial", "mixed", "subscriber"].includes(result.data)
    )
      throw new Error("Kundenstatus nicht verfügbar.");
    customerStatus = result.data;
  }
  return {
    trialEnabled,
    customerStatus,
    db,
    user,
    role: effectiveRole as "parent" | "staff" | "admin" | undefined,
    viewer: undefined as Viewer | undefined,
    name: profile?.full_name ?? "",
  };
}
