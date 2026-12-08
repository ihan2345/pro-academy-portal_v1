import { describe, expect, it } from "vitest";
import { reviewDue } from "@/design-2026/google-review";

describe("Google-Bewertung Pop-up", () => {
  const now = Date.parse("2026-12-08T10:00:00Z");
  it("erscheint erst nach 3 Besuchstagen und 3 besuchten Trainings", () => {
    expect(reviewDue({ days: 2, lastDay: "" }, 10, now)).toBe(false);
    expect(reviewDue({ days: 5, lastDay: "" }, 2, now)).toBe(false);
    expect(reviewDue({ days: 3, lastDay: "" }, 3, now)).toBe(true);
  });
  it("respektiert Später und Nicht mehr zeigen", () => {
    expect(
      reviewDue({ days: 9, lastDay: "", snoozeUntil: now + 1000 }, 9, now),
    ).toBe(false);
    expect(
      reviewDue({ days: 9, lastDay: "", snoozeUntil: now - 1000 }, 9, now),
    ).toBe(true);
    expect(reviewDue({ days: 9, lastDay: "", done: "never" }, 9, now)).toBe(
      false,
    );
    expect(reviewDue({ days: 9, lastDay: "", done: "rated" }, 9, now)).toBe(
      false,
    );
  });
});
