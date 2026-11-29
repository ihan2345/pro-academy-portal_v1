import { expect, it } from "vitest";
import { periodStatus } from "@/lib/period-status";

const now = Date.parse("2026-11-29T10:00:00Z");
const period = (
  starts_at: string,
  ends_at: string,
  status: string,
  subscription_status?: string,
) => ({ starts_at, ends_at, status, subscription_status });

it("shows past periods as paid even when the subscription is overdue now", () => {
  expect(
    periodStatus(period("2026-09-15", "2026-10-15", "active", "past_due"), now),
  ).toEqual({ label: "Bezahlt", tone: "" });
});

it("translates a suspended current period with an overdue payment", () => {
  expect(
    periodStatus(
      period("2026-11-15", "2026-12-15", "suspended", "past_due"),
      now,
    ).label,
  ).toBe("Gesperrt – Zahlung offen");
});

it("calls a cancelled subscription ended, not cancelled by the parents", () => {
  expect(
    periodStatus(
      period("2026-11-14", "2026-12-14", "suspended", "canceled"),
      now,
    ).label,
  ).toBe("Beendet");
});

const allowed = [
  "Aktiv",
  "Testphase",
  "Zahlung offen",
  "Pausiert",
  "Beendet",
  "Gesperrt",
  "Gesperrt – Zahlung offen",
  "Bezahlt",
  "Geplant",
  "Ungültig",
  "Kein Abo",
];

it("never shows a raw English status", () => {
  for (const status of ["suspended", "active", "trialing", "void", "completed"])
    for (const sub of [
      undefined,
      "active",
      "past_due",
      "unpaid",
      "paused",
      "canceled",
      "weird",
    ])
      expect(
        periodStatus(period("2026-11-15", "2026-12-15", status, sub), now)
          .label,
      ).toSatisfy((label: string) => allowed.includes(label));
});

it("keeps active, trial, planned and missing states", () => {
  expect(
    periodStatus(period("2026-11-15", "2026-12-15", "active", "active"), now)
      .label,
  ).toBe("Aktiv");
  expect(
    periodStatus(
      period("2026-11-15", "2026-12-15", "trialing", "trialing"),
      now,
    ).label,
  ).toBe("Testphase");
  expect(
    periodStatus(period("2026-12-15", "2027-01-15", "active", "active"), now)
      .label,
  ).toBe("Geplant");
  expect(periodStatus(null, now).label).toBe("Kein Abo");
});
