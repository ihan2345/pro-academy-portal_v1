import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { beforeAll, afterAll, it, expect } from "vitest";
import { applyProductSchema } from "../scripts/products-local/schema.mjs";
import { KEY_LOGIN_PATTERN, isKeyLoginEmail } from "../src/lib/key-login";

let db: PGlite;
const id = (n: number) =>
  `c0690000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const as = (user: string) =>
  db.exec(
    `set role authenticated; select set_config('request.jwt.claim.sub','${user}',false)`,
  );
const service = () => db.exec("set role service_role");
const reset = () => db.exec("reset role");
const SEED = "0db2cb97981a92abf63de7b2314d082f6772fc566e4a8f2714338918c6c9c849";

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;
 create table storage.buckets(id text primary key,name text,public boolean);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated,service_role;grant select on storage.objects to authenticated;`);
  await applyProductSchema((sql: string) => db.exec(sql));
  for (const [n, role] of [
    [1, "admin"],
    [2, "admin"],
  ] as const) {
    await db.query("insert into auth.users values($1,$2,now())", [
      id(n),
      `u${n}@test.invalid`,
    ]);
    await db.query("insert into profiles(id,role,full_name) values($1,$2,'')", [
      id(n),
      role,
    ]);
  }
  await db.query(
    "insert into platform_permissions(user_id,permission) values($1,'manage_features')",
    [id(1)],
  );
  await db.query("insert into auth.users values($1,$2,now())", [
    id(9),
    "test-admin@schluessel.proacademy-ak.com",
  ]);
});
afterAll(() => db?.close());

it("Format und gesperrte E-Mail-Domain", () => {
  expect(KEY_LOGIN_PATTERN.test("a".repeat(32))).toBe(true);
  expect(KEY_LOGIN_PATTERN.test("a".repeat(31))).toBe(false);
  expect(KEY_LOGIN_PATTERN.test("a".repeat(31) + "-")).toBe(false);
  expect(isKeyLoginEmail(" Test-Admin@Schluessel.ProAcademy-AK.com")).toBe(
    true,
  );
  expect(isKeyLoginEmail("eltern@proacademy-ak.com")).toBe(false);
});

it("Tabelle und Prüf-Funktion sind für angemeldete Personen gesperrt", async () => {
  await as(id(1));
  await expect(db.query("select * from key_login_accounts")).rejects.toThrow();
  await expect(
    db.query("select * from key_login_check($1,'x')", [SEED]),
  ).rejects.toThrow();
  await reset();
});

it("richtiger Schlüssel meldet an, verknüpft Admin, schreibt Audit-Log", async () => {
  await service();
  const hit = await db.query<{ label: string; user_id: string | null }>(
    "select * from key_login_check($1,'abc')",
    [SEED],
  );
  expect(hit.rows[0]).toMatchObject({ label: "test-admin", user_id: null });
  const acc = (
    await db.query<{ id: string }>(
      "select id from key_login_accounts where label='test-admin'",
    )
  ).rows[0];
  await db.query("select key_login_link_user($1,$2)", [acc.id, id(9)]);
  await reset();
  await as(id(9));
  expect(
    (await db.query<{ r: string }>("select public.current_role()::text r"))
      .rows[0].r,
  ).toBe("admin");
  await reset();
  const log = await db.query(
    "select 1 from audit_log where action='key_login_success'",
  );
  expect(log.rows).toHaveLength(1);
});

it("Super-Admin sperrt: Rolle sofort weg; nur Super-Admins dürfen", async () => {
  await as(id(2));
  await expect(
    db.query("select key_login_set_active('test-admin',false)"),
  ).rejects.toThrow(/Forbidden/);
  await expect(db.query("select key_login_overview()")).rejects.toThrow(
    /Forbidden/,
  );
  await reset();
  await as(id(1));
  await db.query("select key_login_set_active('test-admin',false)");
  await reset();
  await as(id(9));
  expect(
    (
      await db.query<{ r: string | null }>(
        "select public.current_role()::text r",
      )
    ).rows[0].r,
  ).toBeNull();
  await reset();
  await service();
  expect(
    (await db.query("select * from key_login_check($1,'abc')", [SEED])).rows,
  ).toHaveLength(0);
  await reset();
});

it("neuer Schlüssel ersetzt den alten und entsperrt", async () => {
  await as(id(1));
  await db.query("select key_login_rotate('test-admin',$1)", [sha("neu")]);
  const o = await db.query<{ o: { accounts: { active: boolean }[] } }>(
    "select key_login_overview() o",
  );
  expect(o.rows[0].o.accounts[0].active).toBe(true);
  await reset();
  await service();
  expect(
    (await db.query("select * from key_login_check($1,'x')", [SEED])).rows,
  ).toHaveLength(0);
  expect(
    (await db.query("select * from key_login_check($1,'x')", [sha("neu")]))
      .rows,
  ).toHaveLength(1);
  await reset();
});

it("mehr als 30 Fehlversuche in 60 Minuten sperren automatisch", async () => {
  await service();
  for (let i = 0; i < 31; i++)
    await db.query("select * from key_login_check($1,'x')", [sha(`f${i}`)]);
  expect(
    (await db.query("select * from key_login_check($1,'x')", [sha("neu")]))
      .rows,
  ).toHaveLength(0);
  await reset();
  const auto = await db.query(
    "select 1 from audit_log where action='key_login_auto_locked'",
  );
  expect(auto.rows).toHaveLength(1);
});
