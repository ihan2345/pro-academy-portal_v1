import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyProductSchema } from "../scripts/products-local/schema.mjs";
import { campRegistrationClosedReason } from "../src/lib/camps/domain";
import { withCampSnapshot } from "../src/lib/server/products/camp-product";
import { decideProduct } from "../src/lib/products/policy";

const future = [
  {
    starts_at: new Date(Date.now() + 30 * 86400000).toISOString(),
    ends_at: new Date(Date.now() + 30 * 86400000 + 5 * 3600000).toISOString(),
  },
];

describe("Camp ausverkauft", () => {
  it("sperrt die Anmeldung, auch wenn das Camp offen ist", () => {
    expect(
      campRegistrationClosedReason({ status: "open", days: future }),
    ).toBeNull();
    expect(
      campRegistrationClosedReason({
        status: "open",
        days: future,
        sold_out_at: new Date().toISOString(),
      }),
    ).toMatch(/ausverkauft/);
  });

  it("zeigt die Shop-Karte weiter, aber als „Ausverkauft“", () => {
    const product: any = {
      kind: "camp",
      status: "active",
      camp_offer_id: "o1",
      channels: ["catalog"],
      price: { id: "p", amount: 100, currency: "eur" },
      rules: {
        visibility: { clauses: [{ include: ["all"], exclude: [] }] },
        purchase: { clauses: [{ include: ["all"], exclude: [] }] },
        usage: { clauses: [] },
      },
    };
    const snapshot = (sold: boolean) => ({
      offer: {
        id: "o1",
        stripe_price_id: "p",
        stripe_product_id: "sp",
        amount: 100,
        currency: "eur",
      },
      camp: {
        id: "c1",
        title: "Camp",
        sold_out_at: sold ? new Date().toISOString() : null,
      },
    });
    expect(withCampSnapshot(product, snapshot(false)).status).toBe("active");
    const sold = withCampSnapshot(product, snapshot(true));
    expect(sold.status).toBe("sold_out");
    const ctx: any = {
      complete: true,
      auth_id: null,
      role: null,
      children: [],
      grants: [],
    };
    const decision = decideProduct(sold, "x", ctx, "catalog");
    expect(decision.label).toBe("Ausverkauft");
    expect(decision.purchasable).toBe(false);
    // Entwürfe/Archiv bleiben unverändert.
    expect(
      withCampSnapshot({ ...product, status: "archived" }, snapshot(true))
        .status,
    ).toBe("archived");
  });
});

describe("Release 070", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite({ extensions: { pg_trgm } });
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;
 create table storage.buckets(id text primary key,name text,public boolean);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated,service_role;grant select on storage.objects to authenticated;`);
    await applyProductSchema((sql: string) => db.exec(sql));
  }, 120000);
  afterAll(() => db?.close());

  it("liefert der Website nur ausverkaufte Live-Camps", async () => {
    const days = JSON.stringify(future);
    for (const [id, status, mode, sold] of [
      ["c0700000-0000-4000-8000-000000000001", "open", "live", true],
      ["c0700000-0000-4000-8000-000000000002", "open", "live", false],
      ["c0700000-0000-4000-8000-000000000003", "open", "test", true],
      ["c0700000-0000-4000-8000-000000000004", "archived", "live", true],
    ] as const)
      await db.query(
        `insert into camps(id,title,location,capacity,buffer_percent,min_age,max_age,days,status,payment_mode,sold_out_at)
         values($1,'Camp','Platz',20,0,6,16,$2,$3,$4,$5)`,
        [id, days, status, mode, sold ? new Date().toISOString() : null],
      );
    await db.exec("set role anon");
    const r = await db.query<{ id: string }>(
      "select id from public.web_public_sold_out_camps()",
    );
    await db.exec("reset role");
    expect(r.rows.map((x) => x.id)).toEqual([
      "c0700000-0000-4000-8000-000000000001",
    ]);
    // Mehrfach ausführbar.
    await applyProductSchema((sql: string) =>
      sql.includes("sold_out_at") ? db.exec(sql) : Promise.resolve(),
    );
  });
});
