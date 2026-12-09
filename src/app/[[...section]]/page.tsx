import { ProductPlans } from "@/components/products/plans";
import { AdminProducts } from "@/components/products/admin";
import { productsEnabled } from "@/lib/server/products/runtime";
import "@/components/products/products.css";
import { TrialTeam } from "@/components/trials/team";
import { trialFeatureEnabled } from "@/lib/trials/server";
import "@/components/trials/trials.css";
import { Activities } from "@/components/activities";
import { PlayerProfiles } from "@/components/player-profiles";
import { ProfileList, ProfileView } from "@/components/parent-profile";
import {
  profileSession,
  profileShell,
  loadParentProfile,
} from "@/lib/server/parent-profile";
import { canOpenPortalSection, portalHome } from "@/lib/portal-access";
import { HttpError } from "@/lib/server/security";
import { redirect } from "next/navigation";
import { notFound } from "next/navigation";
import { loadPortal } from "@/lib/server/data";
import { maskForViewer } from "@/lib/server/viewer";
import { Portal } from "@/components/portal";
import {
  playerArchive,
  subscriptionTimeline,
  trialArchiveRows,
} from "@/lib/server/player-archive";
import type { AdminPreload } from "@/design-2026/admin-preload";
export const dynamic = "force-dynamic";

/**
 * Zentrale: Daten der Kachel „Neueste Spieler“ sofort mit der Seite. Die
 * Abfragen starten hier, die Seite wartet aber nicht darauf: die Ergebnisse
 * kommen im selben Antwort-Strom nach. Scheitert etwas, lädt der Browser
 * den Teil wie bisher selbst (null).
 */
async function adminPreload(): Promise<AdminPreload | undefined> {
  const session = await profileSession().catch(() => null);
  if (!session || session.role !== "admin") return undefined;
  const masked = <T,>(p: Promise<T>) =>
    p.then((v) => maskForViewer(session.viewer, v)).catch(() => null);
  return {
    archive: masked(playerArchive(session).then((r) => r.rows)),
    trials: masked(trialArchiveRows(session)),
    subscriptions: masked(subscriptionTimeline(session)),
  };
}
const routes = [
  "",
  "termine",
  "stempelkarte",
  "berichte",
  "konto",
  "team",
  "team/stempelkarten",
  "admin",
  "admin/stempelkarten",
  "admin/trainingsplanung",
  "admin/spieler",
  "admin/eltern",
  "admin/mitarbeiter",
  "admin/standorte",
  "admin/produkte",
  "admin/produkte-berichte",
  "admin/stripe",
  "admin/einladungen",
  "admin/protokolle",
  "admin/einstellungen",
];
export default async function Page({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const section = (await params).section?.join("/") ?? "";
  if (section.toLowerCase() === "produkte") redirect("/produkte");
  if (section === "admin/produkte/tarife" && productsEnabled()) {
    const initial = await loadPortal("admin/produkte");
    return (
      <Portal initial={initial} section="admin/produkte">
        <div>
          <a href="/admin/produkte">← Zum Verkaufskatalog</a>
          <ProductPlans initial={initial} />
        </div>
      </Portal>
    );
  }
  if (section === "admin/produkte" && productsEnabled()) {
    const session = await profileSession().catch(() => null);
    if (!session?.role) redirect("/login");
    if (session.role !== "admin") redirect(portalHome(session.role));
    return (
      <Portal initial={profileShell(session)} section={section}>
        <AdminProducts />
      </Portal>
    );
  }
  if (/^(admin|team)\/probetraining$/.test(section)) {
    if (!(await trialFeatureEnabled())) notFound();
    return (
      <Portal initial={await loadPortal(section)} section={section}>
        <TrialTeam />
      </Portal>
    );
  }
  if (/^(admin|team)\/aktivitaeten(\/alle)?$/.test(section)) {
    let session;
    try {
      session = await profileSession();
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) redirect("/login");
      throw e;
    }
    if (!canOpenPortalSection(session.role!, section))
      redirect(portalHome(session.role!));
    const base = `/${section.split("/")[0]}/aktivitaeten`;
    return (
      <Portal initial={profileShell(session)} section={section}>
        <Activities base={base} all={section.endsWith("/alle")} />
      </Portal>
    );
  }
  if (/^(admin|team)\/spielerprofile$/.test(section)) {
    let session;
    try {
      session = await profileSession();
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) redirect("/login");
      throw e;
    }
    if (!canOpenPortalSection(session.role!, section))
      redirect(portalHome(session.role!));
    return (
      <Portal initial={profileShell(session)} section={section}>
        <PlayerProfiles
          base={`/${section.split("/")[0]}/elternprofile`}
          admin={session.role === "admin"}
        />
      </Portal>
    );
  }
  const profileRoute =
    /^(?:(admin|team)\/elternprofile(?:\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/einheiten)?)?|profil(\/einheiten)?)$/i.exec(
      section,
    );
  if (profileRoute) {
    let session;
    try {
      session = await profileSession();
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) redirect("/login");
      throw e;
    }
    if (!canOpenPortalSection(session.role!, section))
      redirect(portalHome(session.role!));
    const base = profileRoute[1]
      ? `/${profileRoute[1]}/elternprofile`
      : "/profil";
    let content;
    try {
      content =
        profileRoute[1] && !profileRoute[2] ? (
          <ProfileList base={base} />
        ) : (
          <ProfileView
            key={`${session.role}:${section}`}
            initial={await maskForViewer(
              session.viewer,
              await loadParentProfile(session, profileRoute[2]),
            )}
            base={base}
            full={!!(profileRoute[3] || profileRoute[4])}
          />
        );
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) notFound();
      if (!(e instanceof HttpError)) throw e;
      content = (
        <section className="panel">
          <h1>Elternprofil</h1>
          <p role="alert">{e.message}</p>
        </section>
      );
    }
    return (
      <Portal initial={profileShell(session)} section={section}>
        {content}
      </Portal>
    );
  }
  if (!routes.includes(section)) notFound();
  const initial = await loadPortal(section);
  return (
    <Portal
      initial={initial}
      section={section}
      preload={
        section === "admin" && initial.role === "admin"
          ? await adminPreload()
          : undefined
      }
    />
  );
}
