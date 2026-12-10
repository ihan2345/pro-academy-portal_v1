import {
  giftAccount,
  giftAccountDetail,
  linkGiftAccount,
} from "@/lib/gifts/account";
import { giftStatusView, requestGiftStatusLink } from "@/lib/gifts/status";
import { requireGifts } from "@/lib/gifts/runtime";
import {
  createGiftCheckout,
  giftSettings,
  giftOrderView,
  ownGiftOrder,
  fulfillGiftOrder,
} from "@/lib/gifts/service";
import { campProductPrice } from "./camp-product";
import {
  operationOverview,
  listOrders,
  resumeOrder,
  updateService,
  recheckOrder,
  resolvePaymentReview,
  returnGiftPayment,
} from "./operations";
import { previewGrantChange, applyGrantChange } from "./grants";
import { productIdSchema } from "@/lib/products/domain";
import { isKeyLoginEmail } from "@/lib/key-login";
import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { sessionDb, sessionUser } from "../supabase";
import { serviceDb } from "../service-db";
import { assertLoginCodeSent } from "../login-delivery";
import { assertRole, HttpError, requireOrigin } from "../security";
import { requireProducts, requireProductShop } from "./runtime";
import {
  boundedBody,
  readProductImage,
  uploadProductImage,
  removeProductImage,
  cleanupProductImages,
} from "./images";
import {
  impactProduct,
  listProducts,
  productById,
  productReferences,
  publishProduct,
  saveProduct,
  listFamilies,
} from "./catalog";
import { checked, collect, loadProductContext } from "./context";
import { productSchema } from "@/lib/products/domain";
import { decideProduct } from "@/lib/products/policy";
import { scenarios, simulateProductContext } from "@/lib/products/simulation";
import { validateProductPrice } from "./stripe";
import { checkoutProduct, ownIntent, fulfillCheckout } from "./checkout";
import {
  guestBrowserHash,
  ownGuestIntent,
  requestGuestAccess,
  limitGuestRequest,
  resumeGuestOrder,
} from "./guest-checkout";
import { receiveProductEvent, processProductEvents } from "./events";
import { previewProductChange, confirmProductChange } from "./changes";
const json = (v: unknown, status = 200) =>
  NextResponse.json(v, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function body(request: Request) {
  try {
    return JSON.parse((await boundedBody(request, 65536)).toString());
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Ungültige Anfrage.");
  }
}
export async function productApi(
  request: NextRequest,
  action: string[],
  admin: boolean,
) {
  try {
    requireProducts();
    const method = request.method,
      path = action.join("/");
    if (!admin && path === "webhook" && method === "POST")
      return json(
        await receiveProductEvent(request, await boundedBody(request, 262144)),
      );
    if (method !== "GET") requireOrigin(request);
    const session = await sessionUser();
    if (!admin && !(action[0] === "image" && session?.role === "admin"))
      await requireProductShop();
    if (!admin && action[0] === "image" && method === "GET")
      return await readProductImage(session, productIdSchema.parse(action[1]));
    if (admin) {
      assertRole(session?.role, "admin");
      const s = session!;
      if (
        action[0] === "payments" &&
        action[2] === "resolve" &&
        method === "POST"
      )
        return json(
          await resolvePaymentReview(
            s,
            productIdSchema.parse(action[1]),
            await body(request),
          ),
        );
      if (
        action[0] === "changes" &&
        action[2] === "reconcile" &&
        method === "POST"
      ) {
        const changeId = productIdSchema.parse(action[1]);
        const { reason } = z
          .object({ reason: z.string().trim().min(5).max(500) })
          .strict()
          .parse(await body(request));
        const change = checked(
          await serviceDb()
            .from("product_change_requests")
            .select("subscription_id")
            .eq("id", changeId)
            .maybeSingle(),
        );
        if (!change) throw new HttpError(404, "Wechsel fehlt.");
        const { reconcileProductChanges } = await import("./changes");
        return json(
          await reconcileProductChanges(change.subscription_id, reason),
        );
      }
      if (path === "operations" && method === "GET")
        return json(await operationOverview(s, request.nextUrl.searchParams));
      if (action[0] === "orders" && action.length === 3 && method === "POST") {
        const orderId = productIdSchema.parse(action[1]);
        if (action[2] === "reconcile")
          return json(await recheckOrder(s, orderId, await body(request)));
        if (action[2] === "cancel")
          return json(await resumeOrder(s, orderId, true));
        if (action[2] === "service")
          return json(await updateService(s, orderId, await body(request)));
        if (action[2] === "return-gift")
          return json(await returnGiftPayment(s, orderId, await body(request)));
      }
      if (!path && method === "GET")
        return json(await listProducts(s, request.nextUrl.searchParams, true));
      if (!path && method === "POST")
        return json(await saveProduct(s, await body(request)), 201);
      if (path === "references" && method === "GET")
        return json(await productReferences(s));
      if (path === "families" && method === "GET")
        return json(await listFamilies(s, request.nextUrl.searchParams));
      if (path === "cleanup-images" && method === "POST")
        return json(await cleanupProductImages(s));
      if (path === "process-events" && method === "POST")
        return json(await processProductEvents());
      if (path === "camp-price" && method === "POST") {
        const v = z
          .object({ id: productIdSchema })
          .strict()
          .parse(await body(request));
        return json(await campProductPrice(v.id));
      }
      if (path === "validate-price" && method === "POST") {
        const v = z
          .object({
            id: z.string(),
            kind: z.enum(["subscription", "camp", "other"]),
            product_id: z.string().optional(),
          })
          .strict()
          .parse(await body(request));
        return json(await validateProductPrice(v.id, v.kind, v.product_id));
      }
      if (path === "preview" && method === "POST") {
        const v = z
          .object({
            id: productIdSchema.optional(),
            data: productSchema,
            scenario: z.enum(
              Object.keys(scenarios) as [
                keyof typeof scenarios,
                ...(keyof typeof scenarios)[],
              ],
            ),
            channel: z.enum([
              "homepage",
              "parents",
              "trials",
              "catalog",
              "admin",
            ]),
            parent_id: productIdSchema.optional(),
            player_id: productIdSchema.optional(),
          })
          .strict()
          .parse(await body(request));
        const id = v.id ?? "00000000-0000-4000-8000-000000000099",
          ctx = v.parent_id
            ? await loadProductContext(s, v.parent_id)
            : simulateProductContext(v.scenario, id);
        return json({
          simulation: !v.parent_id,
          context: ctx,
          decision: decideProduct(
            v.data,
            id,
            ctx,
            v.channel,
            v.player_id ?? ctx.children[0]?.id,
          ),
        });
      }
      const id = productIdSchema.parse(action[0]);
      if (action.length === 1 && method === "GET") {
        const p = await productById(id);
        return json({
          ...p,
          assets: await collect(() =>
            serviceDb()
              .from("catalog_product_assets")
              .select("id,alt,width,height,bytes")
              .eq("product_id", id),
          ),
          grants: await collect(() =>
            serviceDb()
              .from("catalog_product_grants")
              .select("*")
              .eq("product_id", id),
          ),
        });
      }
      if (action.length === 1 && method === "PATCH")
        return json(await saveProduct(s, await body(request), id));
      if (action[1] === "impact" && method === "POST")
        return json(await impactProduct(s, id));
      if (action[1] === "publish" && method === "POST")
        return json(
          await publishProduct(
            s,
            id,
            z
              .object({ token: z.string().max(4096) })
              .strict()
              .parse(await body(request)).token,
          ),
        );
      if (action[1] === "assets" && action.length === 2 && method === "POST")
        return json(await uploadProductImage(s, id, request), 201);
      if (action[1] === "assets" && action.length === 3 && method === "DELETE")
        return json(
          await removeProductImage(s, id, productIdSchema.parse(action[2])),
        );
      if (action[1] === "grants-preview" && method === "POST")
        return json(await previewGrantChange(s, id, await body(request)));
      if (action[1] === "grants" && method === "POST")
        return json(
          await applyGrantChange(
            s,
            id,
            z
              .object({ token: z.string().max(8192) })
              .strict()
              .parse(await body(request)).token,
          ),
        );
    } else {
      if (action[0] === "gifts") {
        requireGifts();
        if (path === "gifts/mine" && method === "GET")
          return json(await giftAccount(session));
        if (path === "gifts/mine" && method === "POST") {
          if (!session) throw new HttpError(401, "Bitte anmelden.");
          await limitGuestRequest(`gift-link:${session.user.id}`);
          return json(await linkGiftAccount(session, await body(request)));
        }
        if (action[1] === "mine" && action.length === 3 && method === "GET")
          return json(
            await giftAccountDetail(session, productIdSchema.parse(action[2])),
          );
        if (path === "gifts/settings" && method === "GET")
          return json(await giftSettings());
        if (path === "gifts/checkout" && method === "POST") {
          const hash = await guestBrowserHash(true);
          await limitGuestRequest(`gift-checkout:${hash}`);
          return json(await createGiftCheckout(session, await body(request)));
        }
        if (
          path === "gifts/wallet" ||
          path === "gifts/claim" ||
          path === "gifts/access"
        )
          throw new HttpError(
            410,
            "Geschenkcodes werden direkt im Checkout verwendet. Deinen Stand findest du unter Bestellstatus.",
          );
        if (action[1] === "orders" && action.length === 3 && method === "GET")
          return json(
            await giftOrderView(
              productIdSchema.parse(action[2]),
              request.nextUrl.searchParams.get("key") ?? "",
            ),
          );
        if (
          action[1] === "orders" &&
          action[3] === "reconcile" &&
          action.length === 4 &&
          method === "POST"
        ) {
          const v = z
              .object({ key: z.string().max(100) })
              .strict()
              .parse(await body(request)),
            id = productIdSchema.parse(action[2]);
          await ownGiftOrder(id, v.key);
          await limitGuestRequest(`gift-reconcile:${id}`);
          await fulfillGiftOrder(id);
          return json(await giftOrderView(id, v.key));
        }
        if (action[1] === "status" && action.length === 3 && method === "GET")
          return json(
            await giftStatusView(
              productIdSchema.parse(action[2]),
              request.nextUrl.searchParams.get("key") ?? "",
            ),
          );
        if (path === "gifts/status-link" && method === "POST") {
          const v = z
            .object({
              id: productIdSchema,
              email: z.email().max(254),
              scope: z.enum(["buyer", "recipient"]).optional(),
            })
            .strict()
            .parse(await body(request));
          await limitGuestRequest(`gift-status-link:${v.id}`);
          return json(await requestGiftStatusLink(v.id, v.email));
        }
        throw new HttpError(404, "Geschenkfunktion nicht gefunden.");
      }
      if (!path && method === "GET")
        return json(await listProducts(session, request.nextUrl.searchParams));
      if (path === "register" && method === "POST") {
        const v = z
          .object({ email: z.email() })
          .strict()
          .parse(await body(request));
        if (isKeyLoginEmail(v.email))
          throw new HttpError(
            400,
            "Bitte eine andere E-Mail-Adresse verwenden.",
          );
        const key = createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
          .update(v.email.toLowerCase())
          .digest("hex");
        if (!checked(await serviceDb().rpc("limit_product_request", { key })))
          throw new HttpError(429, "Bitte später erneut versuchen.");
        const db = await sessionDb();
        const store = await cookies();
        store.set("pa_product_return", "1", {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 3600,
        });
        const sent = await db.auth.signInWithOtp({
          email: v.email,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: `${process.env.APP_URL}/auth/callback`,
          },
        });
        assertLoginCodeSent(sent?.error ?? null);
        return json({
          ok: true,
          message:
            "Wenn möglich, wurde ein Zugangslink an deine Adresse gesendet. Bitte bestätige die Anmeldung.",
        });
      }
      if (path === "prepare" && method === "POST") {
        const v = z
            .object({ full_name: z.string().trim().min(2).max(160) })
            .strict()
            .parse(await body(request)),
          db = await sessionDb();
        const {
          data: { user },
        } = await db.auth.getUser();
        if (!user?.email_confirmed_at)
          throw new HttpError(401, "Bitte zuerst deine E-Mail bestätigen.");
        const r = await db.rpc("prepare_product_parent", v);
        if (r.error)
          throw new HttpError(
            409,
            "Bestehende Familienzuordnung bitte prüfen lassen oder Elternnamen ergänzen.",
          );
        return json({ ok: true });
      }
      if (
        action.length === 2 &&
        action[1] === "checkout" &&
        method === "POST" &&
        !session?.user
      ) {
        const value = await body(request);
        const hash = await guestBrowserHash(true);
        await limitGuestRequest(`guest-checkout:${hash}`);
        // Cloudflare supplies this header; do not trust a public forwarding chain.
        if (process.env.APP_MODE === "production")
          await limitGuestRequest(
            `guest-ip:${request.headers.get("cf-connecting-ip") ?? "unknown"}`,
          );
        return json(
          await checkoutProduct(
            null,
            productIdSchema.parse(action[0]),
            value,
            hash!,
          ),
        );
      }
      if (
        action[0] === "purchases" &&
        action.length >= 2 &&
        (!session?.user || !session.role)
      ) {
        const i = await ownGuestIntent(action[1]);
        if (action[2] === "access" && method === "POST")
          return json(await requestGuestAccess(i.id));
        if (["resume", "cancel"].includes(action[2]) && method === "POST") {
          await limitGuestRequest(`guest-resume:${i.id}`);
          return json(await resumeGuestOrder(i.id, action[2] === "cancel"));
        }
        if (action[2] === "reconcile" && method === "POST") {
          await limitGuestRequest(`guest-status:${i.id}`);
          return json(await fulfillCheckout(i.id));
        }
        if (action.length === 2 && method === "GET")
          return json({
            id: i.id,
            status: i.status,
            name: i.product.name,
            guest: true,
            account_pending: !i.auth_id,
            payment_confirmed: !!i.proof,
            expires_at: i.expires_at,
          });
      }
      if (!session?.user) throw new HttpError(401, "Bitte zuerst anmelden.");
      if (path === "orders" && method === "GET")
        return json(await listOrders(session, request.nextUrl.searchParams));
      if (action[0] === "orders" && action.length === 3 && method === "POST") {
        const orderId = productIdSchema.parse(action[1]);
        if (action[2] === "resume")
          return json(await resumeOrder(session, orderId));
        if (action[2] === "cancel")
          return json(await resumeOrder(session, orderId, true));
      }
      if (path === "accounts" && method === "GET") {
        const ctx = await loadProductContext(session);
        return json({
          accounts: ctx.parent_id
            ? checked(
                await serviceDb()
                  .from("parent_stripe_customers")
                  .select("stripe_customer_id")
                  .eq("parent_id", ctx.parent_id),
              )
            : [],
        });
      }
      if (action[0] === "purchases" && action.length >= 2) {
        const i = await ownIntent(session, action[1]);
        if (action[2] === "reconcile" && method === "POST")
          return json(await fulfillCheckout(i.id));
        if (method === "GET")
          return json({
            id: i.id,
            status: i.status,
            reason: i.reason,
            name: i.product.name,
            expires_at: i.expires_at,
          });
      }
      if (
        action[0] === "changes" &&
        action[2] === "confirm" &&
        method === "POST"
      )
        return json(
          await confirmProductChange(session, productIdSchema.parse(action[1])),
        );
      const id = productIdSchema.parse(action[0]);
      if (action[1] === "access" && method === "GET") {
        const ctx = await loadProductContext(session),
          player = productIdSchema.parse(
            request.nextUrl.searchParams.get("player"),
          );
        if (!ctx.parent_id || !ctx.children.some((c) => c.id === player))
          throw new HttpError(404, "Eigene Kinderzuordnung fehlt.");
        const p = await productById(id);
        const purchases = await collect(() =>
          serviceDb()
            .from("product_purchase_intents")
            .select("id,product")
            .eq("product_id", id)
            .eq("parent_id", ctx.parent_id)
            .eq("player_id", player)
            .eq("status", "fulfilled"),
        );
        const versions =
          p.published?.kind === "other"
            ? p.published
              ? [p.published]
              : []
            : purchases
                .map((x) => x.product)
                .concat(p.published ? [p.published] : []);
        return json({
          product_id: id,
          player_id: player,
          usable: versions.some(
            (v) => decideProduct(v, id, ctx, "catalog", player).usable,
          ),
          checked_at: new Date().toISOString(),
        });
      }
      if (action[1] === "checkout" && method === "POST")
        return json(await checkoutProduct(session, id, await body(request)));
      if (action[1] === "change-preview" && method === "POST")
        return json(
          await previewProductChange(session, id, await body(request)),
        );
    }
    throw new HttpError(405, "Diese Aktion ist nicht verfügbar.");
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError)
      return json({ error: e.issues.map((i) => i.message).join(" ") }, 400);
    console.error("Product request failed", {
      action: action.slice(0, 2).join("/"),
      message: e instanceof Error ? e.name : "unknown",
    });
    return json(
      {
        error:
          "Produktanfrage konnte nicht abgeschlossen werden. Bitte erneut versuchen.",
      },
      500,
    );
  }
}
