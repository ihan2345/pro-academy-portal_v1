// Status eines Leistungszeitraums aus Elternsicht.
// `subscription_status` ist der HEUTIGE Stripe-Status des Abos. Er darf nur
// den laufenden Zeitraum beschreiben, nie vergangene: Ein abgelaufener Monat
// wurde bezahlt, auch wenn das Abo heute überfällig oder beendet ist.
export type PeriodTone = "" | "lime" | "purple" | "amber" | "red";
export type PeriodStatus = { label: string; tone: PeriodTone };

type PeriodLike = {
  starts_at: string;
  ends_at: string;
  status: string;
  subscription_status?: string;
};

const unpaid = new Set(["past_due", "unpaid", "incomplete"]);

const subscriptionStatus: Record<string, PeriodStatus> = {
  active: { label: "Aktiv", tone: "lime" },
  trialing: { label: "Testphase", tone: "purple" },
  past_due: { label: "Zahlung offen", tone: "amber" },
  unpaid: { label: "Zahlung offen", tone: "amber" },
  incomplete: { label: "Zahlung offen", tone: "amber" },
  paused: { label: "Pausiert", tone: "amber" },
  // Stripe beendet Abos auch selbst, z. B. nach fehlgeschlagenen Zahlungen.
  // „Gekündigt“ würde eine Kündigung durch die Eltern unterstellen.
  canceled: { label: "Beendet", tone: "red" },
  incomplete_expired: { label: "Beendet", tone: "red" },
};

export function periodStatus(
  period: PeriodLike | null | undefined,
  now = Date.now(),
): PeriodStatus {
  if (!period) return { label: "Kein Abo", tone: "" };
  if (period.status === "void") return { label: "Ungültig", tone: "" };
  if (Date.parse(period.starts_at) > now)
    return { label: "Geplant", tone: "purple" };
  const sub = period.subscription_status ?? "";
  if (Date.parse(period.ends_at) <= now) {
    // Ein Zeitraum wird nur gesperrt, solange er läuft. Wer ihn bis zum Ende
    // aktiv hatte, hat ihn bezahlt.
    if (period.status === "suspended") return { label: "Gesperrt", tone: "" };
    return { label: "Bezahlt", tone: "" };
  }
  if (period.status === "suspended") {
    if (unpaid.has(sub))
      return { label: "Gesperrt – Zahlung offen", tone: "amber" };
    if (sub === "canceled" || sub === "incomplete_expired")
      return { label: "Beendet", tone: "red" };
    if (sub === "paused") return { label: "Pausiert", tone: "amber" };
    return { label: "Gesperrt", tone: "amber" };
  }
  if (period.status === "trialing") return subscriptionStatus.trialing;
  return subscriptionStatus[sub] ?? subscriptionStatus.active;
}
