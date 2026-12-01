import { productsEnabled } from "./products/runtime";
import "server-only";
import { optionalBackfills } from "./v2-availability";
import { readAll } from "./read-all";
import { backfillColumns } from "../backfills";
import { campContext, childBenefit } from "../camps/service";
import { campEnabled, campLocalEnabled } from "../camps/guard";
import { campPaymentMode } from "../camps/runtime";
import { redirect } from "next/navigation";
import type { PortalData, Training, Report } from "../types";
import { sessionUser } from "./supabase";
import { maskForViewer, viewerBlockedSection } from "./viewer";
import { periodLabel, disciplineStats, isRemovedParticipant } from "../domain";
import {
  campAccessRedirect,
  canOpenPortalSection,
  portalHome,
} from "../portal-access";
export async function loadPortal(section: string): Promise<PortalData> {
  const started = Date.now();
  const session = await sessionUser();
  const sessionMs = Date.now() - started;
  if (!session?.role) redirect("/login");
  if (!canOpenPortalSection(session.role, section))
    redirect(portalHome(session.role));
  if (session.viewer && viewerBlockedSection(section)) redirect("/admin");
  const campsEnabled =
    campEnabled() &&
    (campLocalEnabled() ||
      campPaymentMode() === "live" ||
      ["staff", "admin"].includes(session.role));
  let campAccess: "active" | "past" | "only" | undefined;
  if (campsEnabled && session.role === "parent") {
    const context = await campContext();
    const benefits = await Promise.all(
      context.children.map((c) => childBenefit(c.id)),
    );
    campAccess = benefits.some((b) => b.group === "subscriber")
      ? "active"
      : benefits.some((b) => b.group === "former")
        ? "past"
        : "only";
    const target = campAccessRedirect(campAccess, section);
    if (target) redirect(target);
  }
  const { db } = session;
  // Probetraining-Profile und Mail-Status laufen gleichzeitig mit den
  // Hauptdaten statt danach (gleiche Abfragen, nur nicht mehr nacheinander).
  // Promise.resolve startet die Abfrage sofort (Supabase-Abfragen laufen
  // sonst erst beim späteren await los).
  const trialPlayersRequest =
    session.trialEnabled && session.role !== "parent"
      ? Promise.resolve(
          db
            .from("trial_players")
            .select("id,first_name,last_name,birth_date,team"),
        )
      : Promise.resolve({ data: [], error: null });
  trialPlayersRequest.catch(() => undefined);
  // Teilnehmer-Kreise: aktiver Elternring + versendete Teilnahmemail (Release 058).
  // Fehlt die Funktion noch oder schlägt sie fehl, bleiben die Kreise wie bisher.
  const mailStateRequest: Promise<{ data: unknown; error: unknown }> =
    session.role === "staff" || session.role === "admin"
      ? Promise.resolve()
          .then(() => db.rpc("team_participant_mail_state"))
          .then(
            (r) => r,
            (error: unknown) => ({ data: [], error }),
          )
      : Promise.resolve({ data: [], error: null });
  const results = await Promise.all([
    db
      .from("players")
      .select(session.role === "parent" ? "id,first_name,last_name,team" : "*")
      .is("archived_at", null),
    db
      .from("entitlement_periods")
      .select("*,subscriptions(status)")
      .order("starts_at", { ascending: false }),
    readAll(
      db,
      "training_events",
      "*,event_participants(*),locations(*),staff_profiles(*),event_private_notes(note)",
    ).then((data) => ({
      data: data.sort((a, b) =>
        String(b.starts_at).localeCompare(String(a.starts_at)),
      ),
      error: null,
    })),
    db
      .from("report_snapshots")
      .select("*")
      .order("created_at", { ascending: false }),
    db.from("locations").select("*").eq("active", true),
    db.from("staff_profiles").select("*").eq("active", true),
    session.role === "parent"
      ? db
          .from("parent_stripe_customers")
          .select("stripe_customer_id")
          .order("created_at")
      : Promise.resolve({ data: [], error: null }),
    optionalBackfills(
      readAll(db, "training_backfills", backfillColumns).then((data) => ({
        data,
        error: null,
      })),
    ),
  ]);
  for (const result of results)
    if (result.error)
      throw new Error("Portaldaten konnten nicht geladen werden");
  const [
    players,
    periods,
    events,
    reports,
    locations,
    trainers,
    billingCustomers,
    backfills,
  ] = results.map((r) => r.data ?? []);
  const trialPlayers = await trialPlayersRequest;
  if (trialPlayers.error)
    throw new Error("Probetraining-Profile konnten nicht geladen werden");
  const mailState = await mailStateRequest;
  // Zeitmessung für Cloudflare-Logs (Workers → Logs, Suche „ladezeit“).
  console.log(
    JSON.stringify({
      ladezeit: "portal",
      section: section || "start",
      role: session.role,
      anmeldung_ms: sessionMs,
      gesamt_ms: Date.now() - started,
      trainings: events.length,
    }),
  );
  const activeParentPlayers = new Set<string>(),
    attendanceSent = new Set<string>();
  for (const row of (mailState.error ? [] : (mailState.data ?? [])) as {
    kind: string;
    player_id: string;
    event_id: string | null;
  }[]) {
    if (row.kind === "active_parent") activeParentPlayers.add(row.player_id);
    else if (row.kind === "attendance_sent")
      attendanceSent.add(`${row.event_id}:${row.player_id}`);
  }
  return maskForViewer(session.viewer, {
    read_only: !!session.viewer,
    clear_names: session.viewer?.clearNames,
    products_enabled: productsEnabled(),
    trial_players: (trialPlayers.data ?? []).map((p) => ({
      ...p,
      birth_year: Number(p.birth_date.slice(0, 4)),
    })),
    trial_access:
      session.trialEnabled &&
      ["trial", "mixed"].includes(session.customerStatus),
    trial_enabled: session.trialEnabled,
    camp_enabled: campsEnabled,
    camp_access: campAccess,
    role: session.role,
    user_name: session.name.split(" ")[0] || "Willkommen",
    email: session.user.email ?? "",
    players: players as PortalData["players"],
    backfills: backfills as unknown as PortalData["backfills"],
    billing_customers: billingCustomers as PortalData["billing_customers"],
    periods: periods.map((p) => ({
      ...p,
      subscription_status: p.subscriptions?.status,
    })) as PortalData["periods"],
    events: events.map((e) => ({
      ...e,
      location_name: e.locations?.name ?? "",
      address: e.locations?.address ?? "",
      trainer_name: e.staff_profiles?.display_name ?? "",
      internal_note: e.event_private_notes?.note ?? "",
      participants: e.event_participants
        .map((p: any) => ({
          ...p,
          player_id: p.trial_player_id ?? p.player_id,
          parent_active: activeParentPlayers.has(p.player_id),
          attendance_mail_sent: attendanceSent.has(`${e.id}:${p.player_id}`),
        }))
        .filter(
          (p: Parameters<typeof isRemovedParticipant>[0]) =>
            !isRemovedParticipant(p),
        ),
    })) as Training[],
    reports: reports.map((r) => ({
      id: r.id,
      player_id: r.player_id,
      period_id: r.period_id,
      version: r.version,
      created_at: r.created_at,
      product_name: r.snapshot.product_name,
      period_label: periodLabel(r.snapshot.starts_at, r.snapshot.ends_at),
      completed: r.snapshot.completed,
      units: r.snapshot.included_units,
      minutes: r.snapshot.minutes,
      athletics_units: r.snapshot.athletics_units ?? 0,
      football_completed: disciplineStats(
        (r.snapshot.events ?? []).filter(
          (e: { status: string }) =>
            r.snapshot.attendance_policy === "charged_absences_v1" ||
            r.snapshot.attendance_policy === "team_cancellations_free_v2" ||
            !["cancelled", "absent"].includes(e.status),
        ),
      ).football.completed,
      athletics_completed: disciplineStats(
        (r.snapshot.events ?? []).filter(
          (e: { status: string }) =>
            r.snapshot.attendance_policy === "charged_absences_v1" ||
            r.snapshot.attendance_policy === "team_cancellations_free_v2" ||
            !["cancelled", "absent"].includes(e.status),
        ),
      ).athletics.completed,
    })) as Report[],
    locations: locations as PortalData["locations"],
    trainers: trainers.map((t) => ({ id: t.id, name: t.display_name })),
    whatsapp: process.env.WHATSAPP_NUMBER ?? "",
  } as PortalData);
}
