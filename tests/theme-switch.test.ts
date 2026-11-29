import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  rows: [] as { key: string; enabled: boolean }[],
  fail: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/server/service-db", () => ({
  serviceDb: () => ({
    from: () => ({
      select: () => ({
        in: async () =>
          m.fail
            ? { data: null, error: { message: "x" } }
            : { data: m.rows, error: null },
      }),
    }),
  }),
}));
import { themeSwitchAllowed } from "../src/lib/server/theme-switch";
const set = (main: boolean | null, adminsOnly: boolean | null) => {
  m.rows = [];
  if (main !== null) m.rows.push({ key: "theme_switch", enabled: main });
  if (adminsOnly !== null)
    m.rows.push({ key: "theme_switch_admins_only", enabled: adminsOnly });
};
beforeEach(() => {
  m.fail = false;
});
it("is off for everyone by default and without the release", async () => {
  set(false, true);
  for (const role of ["admin", "staff", "parent"])
    expect(await themeSwitchAllowed(role, false)).toBe(false);
  set(null, null);
  expect(await themeSwitchAllowed("admin", false)).toBe(false);
});
it("only admins (not the read-only role) when limited", async () => {
  set(true, true);
  expect(await themeSwitchAllowed("admin", false)).toBe(true);
  expect(await themeSwitchAllowed("admin", true)).toBe(false);
  expect(await themeSwitchAllowed("staff", false)).toBe(false);
  expect(await themeSwitchAllowed("parent", false)).toBe(false);
  set(true, null);
  expect(await themeSwitchAllowed("parent", false)).toBe(false);
});
it("everyone when opened to all", async () => {
  set(true, false);
  for (const role of ["admin", "staff", "parent"])
    expect(await themeSwitchAllowed(role, false)).toBe(true);
});
it("fails closed on errors", async () => {
  set(true, false);
  m.fail = true;
  expect(await themeSwitchAllowed("admin", false)).toBe(false);
});
