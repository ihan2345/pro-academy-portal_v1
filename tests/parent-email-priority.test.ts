import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sameFamilyEmail } from "../src/lib/family-accounts";

// Release 068: gleiche E-Mail = ein Elternprofil, Zusammenführen von Dubletten.
let db: PGlite;
const superAdmin = "92000000-0000-0000-0000-000000000001";
const admin = "92000000-0000-0000-0000-000000000002";
const fatherLogin = "92000000-0000-0000-0000-000000000003";
const query = async (sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).rows as Record<string, any>[];
async function asUser(id: string, sql: string, params: unknown[] = []) {
  await db.exec("begin; set local role authenticated");
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
    const result = await query(sql, params);
    await db.exec("commit");
    return result;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
}
const child = async (first: string) =>
  (
    await query(
      "insert into players(first_name,last_name) values($1,'Masic') returning id",
      [first],
    )
  )[0].id as string;
async function link(
  customer: string,
  player: string,
  name: string,
  email: string,
  parentId?: string,
) {
  await query(
    "insert into subscriptions(stripe_customer_id,stripe_subscription_id,status) values($1,$2,'active') on conflict do nothing",
    [customer, `sub_${customer}`],
  );
  return (
    await query("select link_stripe_family($1) id", [
      JSON.stringify({
        customer_id: customer,
        subscription_id: `sub_${customer}`,
        item_id: `si_${customer}`,
        player_id: player,
        parent_name: name,
        email,
        parent_id: parentId,
        actor_id: superAdmin,
      }),
    ])
  )[0].id as string;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,service_role; grant execute on function auth.uid() to authenticated,service_role;
    create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security; grant usage on schema storage to authenticated,service_role; grant select on storage.objects to authenticated;`);
  for (const file of readdirSync("supabase/migrations").sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  await db.exec(
    readFileSync("supabase/release/068-parent-email-priority.sql", "utf8"),
  );
  for (const [id, role] of [
    [superAdmin, "admin"],
    [admin, "admin"],
    [fatherLogin, "parent"],
  ]) {
    await query("insert into auth.users values($1,$2,now())", [
      id,
      `${id}@example.invalid`,
    ]);
    await query("insert into profiles(id,full_name,role) values($1,'T',$2)", [
      id,
      role,
    ]);
  }
  await query(
    "insert into platform_permissions(user_id,permission) values($1,'manage_features')",
    [superAdmin],
  );
});
afterAll(async () => {
  await db?.close();
});

it("matches Stripe customers by email only, whatever the name", () => {
  expect(
    sameFamilyEmail(
      { contact_email: " Vater@Example.invalid " },
      { email: "vater@example.invalid" },
    ),
  ).toBe(true);
  expect(
    sameFamilyEmail({ contact_email: "a@example.invalid" }, { email: "" }),
  ).toBe(false);
});

it("puts a sibling with a different Stripe name into the same parent profile", async () => {
  const adian = await child("Adian"),
    lejs = await child("Lejs");
  const father = await link(
    "cus_adian",
    adian,
    "Ermin Masic",
    "masic@example.invalid",
  );
  expect(
    await link("cus_lejs", lejs, "Lejs Masic", " MASIC@example.invalid "),
  ).toBe(father);
  // Explizite Eltern-ID: Name darf abweichen, E-Mail nicht.
  const third = await child("Drittes");
  expect(
    await link(
      "cus_third",
      third,
      "Andere Person",
      "masic@example.invalid",
      father,
    ),
  ).toBe(father);
  await expect(
    link(
      "cus_x",
      await child("X"),
      "Ermin Masic",
      "other@example.invalid",
      father,
    ),
  ).rejects.toThrow("E-Mail muss");
  expect(
    (
      await query(
        "select count(*)::int n from parents where lower(contact_email)='masic@example.invalid'",
      )
    )[0].n,
  ).toBe(1);
  expect(
    await query(
      "select stripe_customer_id from parent_stripe_customers where parent_id=$1",
      [father],
    ),
  ).toHaveLength(3);
});

it("refuses to guess when two profiles already share the email", async () => {
  await query(
    "insert into parents(full_name,contact_email) values('Dup A','dup@example.invalid'),('Dup B','dup@example.invalid')",
  );
  await expect(
    link("cus_dup", await child("Dup"), "Dup C", "dup@example.invalid"),
  ).rejects.toThrow("Mehrere Elternkonten");
});

it("merges a duplicate profile: children, Stripe customers, subscriptions, login; archives the other", async () => {
  const a = await child("Kind A"),
    b = await child("Kind B");
  const [keep, drop] = (
    await query(
      "insert into parents(full_name,contact_email,stripe_customer_id) values('Vater','merge@example.invalid',null),('Kind B Elternteil','merge@example.invalid','cus_merge_b') returning id",
    )
  ).map((r) => r.id as string);
  await query("update parents set auth_user_id=$1,phone='0170' where id=$2", [
    fatherLogin,
    drop,
  ]);
  await query(
    "insert into parent_players(parent_id,player_id) values($1,$2),($3,$4)",
    [keep, a, drop, b],
  );
  await query(
    "insert into subscriptions(parent_id,stripe_customer_id,stripe_subscription_id,status) values($1,'cus_merge_b','sub_merge_b','active')",
    [drop],
  );
  // Nicht-Super-Admins dürfen nicht zusammenführen.
  await expect(
    asUser(admin, "select merge_parent_profiles($1,$2)", [keep, drop]),
  ).rejects.toThrow("Forbidden");
  const result = (
    await asUser(superAdmin, "select merge_parent_profiles($1,$2) r", [
      keep,
      drop,
    ])
  )[0].r;
  expect(result).toMatchObject({ children: 1, login_moved: true });
  expect(
    (
      await query(
        "select player_id from parent_players where parent_id=$1 order by player_id",
        [keep],
      )
    ).map((r) => r.player_id),
  ).toEqual([a, b].sort());
  expect(
    (
      await query(
        "select parent_id from subscriptions where stripe_subscription_id='sub_merge_b'",
      )
    )[0].parent_id,
  ).toBe(keep);
  const [kept] = await query("select * from parents where id=$1", [keep]);
  expect(kept).toMatchObject({
    auth_user_id: fatherLogin,
    stripe_customer_id: "cus_merge_b",
    phone: "0170",
    archived_at: null,
  });
  const [gone] = await query("select * from parents where id=$1", [drop]);
  expect(gone.archived_at).not.toBeNull();
  expect(gone.auth_user_id).toBeNull();
  // Der Vater sieht jetzt beide Kinder und den Stripe-Kunden.
  expect(
    await asUser(fatherLogin, "select id from players where id in ($1,$2)", [
      a,
      b,
    ]),
  ).toHaveLength(2);
  expect(
    await asUser(
      fatherLogin,
      "select stripe_customer_id from parent_stripe_customers",
    ),
  ).toEqual([{ stripe_customer_id: "cus_merge_b" }]);
  expect(
    await query(
      "select id from audit_log where action='PARENT_MERGE' and record_id=$1",
      [keep],
    ),
  ).toHaveLength(1);
});

it("refuses merges with two logins, different emails or archived profiles", async () => {
  const rows = await query(
    "insert into parents(full_name,contact_email,auth_user_id) values('L1','two@example.invalid',$1),('L2','two@example.invalid',$2),('Other','other-merge@example.invalid',null) returning id",
    [admin, superAdmin],
  );
  await expect(
    asUser(superAdmin, "select merge_parent_profiles($1,$2)", [
      rows[0].id,
      rows[1].id,
    ]),
  ).rejects.toThrow("Beide Profile haben einen Login");
  await expect(
    asUser(superAdmin, "select merge_parent_profiles($1,$2)", [
      rows[0].id,
      rows[2].id,
    ]),
  ).rejects.toThrow("derselben E-Mail");
  await expect(
    asUser(superAdmin, "select merge_parent_profiles($1,$1)", [rows[0].id]),
  ).rejects.toThrow("zwei verschiedene");
});

it("merges on the full release chain and keeps conflicting per-profile rows as history", async () => {
  const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
  const { applyProductSchema } =
    await import("../scripts/products-local/schema.mjs");
  const full = new PGlite({ extensions: { pg_trgm } });
  try {
    await full.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;
 create table storage.buckets(id text primary key,name text,public boolean);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated,service_role;grant select on storage.objects to authenticated;`);
    await applyProductSchema((sql: string) => full.exec(sql));
    await full.query("insert into auth.users values($1,'s@x.invalid',now())", [
      superAdmin,
    ]);
    await full.query(
      "insert into profiles(id,role,full_name) values($1,'admin','Chef')",
      [superAdmin],
    );
    await full.query(
      "insert into platform_permissions(user_id,permission) values($1,'manage_features')",
      [superAdmin],
    );
    const ids = (
      await full.query<{ id: string }>(
        "insert into parents(full_name,contact_email) values('A','full@example.invalid'),('B','full@example.invalid') returning id",
      )
    ).rows.map((r) => r.id);
    await full.query(
      "insert into parent_email_preferences(parent_id,enabled) values($1,true),($2,false)",
      ids,
    );
    await full.exec("begin; set local role authenticated");
    await full.query("select set_config('request.jwt.claim.sub',$1,true)", [
      superAdmin,
    ]);
    const r = (
      await full.query<{ r: any }>("select merge_parent_profiles($1,$2) r", ids)
    ).rows[0].r;
    await full.exec("commit");
    expect(r.skipped).toContain("parent_email_preferences.parent_id");
    expect(
      (
        await full.query<{ archived: boolean }>(
          "select archived_at is not null archived from parents where id=$1",
          [ids[1]],
        )
      ).rows[0].archived,
    ).toBe(true);
  } finally {
    await full.close();
  }
}, 120000);
