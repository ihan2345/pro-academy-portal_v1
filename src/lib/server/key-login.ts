import "server-only";
import { createHmac } from "node:crypto";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { z } from "zod";
import { sessionDb, serviceDb } from "./supabase";
import { HttpError, hashToken } from "./security";
import { required } from "./config";
import { KEY_LOGIN_PATTERN, isKeyLoginEmail } from "../key-login";

export { isKeyLoginEmail };

const WRONG =
  "Dieser Zugangsschlüssel ist ungültig oder gesperrt. Bitte prüfe die Eingabe.";

/**
 * Begrenzt Schlüssel-Versuche: je IP und zusätzlich für alle zusammen.
 * Der globale Topf bremst auch verteilte Versuche aus vielen Netzen.
 */
async function limitKeyLogin(request: Request) {
  if (
    process.env.NODE_ENV === "development" &&
    ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname)
  )
    return;
  const { env } = getCloudflareContext();
  const limiter = (
    env as unknown as {
      CAMP_REQUEST_LIMIT?: {
        limit(input: { key: string }): Promise<{ success: boolean }>;
      };
    }
  ).CAMP_REQUEST_LIMIT;
  const ip = request.headers.get("cf-connecting-ip");
  if (!limiter || !ip)
    throw new HttpError(503, "Bitte versuche es später erneut.");
  for (const value of [`ip:${ip}`, "all"]) {
    if (!(await limiter.limit({ key: limiterKey(value) })).success)
      throw new HttpError(
        429,
        "Bitte warte eine Minute und versuche es erneut.",
      );
  }
}
function limiterKey(value: string) {
  return createHmac("sha256", required("SUPABASE_SERVICE_ROLE_KEY"))
    .update(`key-login:${value}`)
    .digest("hex");
}
/** Kurze, nicht rückrechenbare Kennung der IP fürs Protokoll (keine IP speichern). */
function sourceTag(request: Request) {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  return limiterKey(`source:${ip}`).slice(0, 12);
}

type Account = {
  id: string;
  label: string;
  email: string;
  user_id: string | null;
};

/** Legt den Supabase-Benutzer beim ersten Login an (ohne Mail) bzw. findet ihn. */
async function ensureUser(account: Account) {
  const admin = serviceDb();
  if (account.user_id) return account.user_id;
  const created = await admin.auth.admin.createUser({
    email: account.email,
    email_confirm: true,
    user_metadata: { display_name: account.label },
  });
  let userId = created.data.user?.id;
  if (!userId) {
    // Gibt es den Benutzer schon (z. B. abgebrochener erster Versuch)?
    for (let page = 1; page <= 20 && !userId; page++) {
      const list = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (list.error) break;
      userId = list.data.users.find(
        (u) => u.email?.toLowerCase() === account.email,
      )?.id;
      if (list.data.users.length < 200) break;
    }
  }
  if (!userId)
    throw new HttpError(
      503,
      "Das Schlüssel-Konto konnte nicht angelegt werden.",
    );
  const linked = await admin.rpc("key_login_link_user", {
    p_id: account.id,
    p_user: userId,
  });
  if (linked.error) throw new HttpError(403, WRONG);
  return userId;
}

export async function loginWithKey(request: Request, body: unknown) {
  const parsed = z.object({ key: z.string().trim() }).safeParse(body);
  const key = parsed.success ? parsed.data.key : "";
  await limitKeyLogin(request);
  if (!KEY_LOGIN_PATTERN.test(key))
    throw new HttpError(
      400,
      "Der Zugangsschlüssel hat genau 32 Zeichen (Buchstaben und Ziffern).",
    );
  const admin = serviceDb();
  const check = await admin.rpc("key_login_check", {
    p_hash: hashToken(key),
    p_source: sourceTag(request),
  });
  if (check.error) {
    if (/key_login_check/.test(check.error.message))
      throw new HttpError(
        503,
        "Die Schlüssel-Anmeldung ist noch nicht eingerichtet.",
      );
    throw new HttpError(503, "Bitte versuche es später erneut.");
  }
  const account = (check.data as Account[] | null)?.[0];
  if (!account) throw new HttpError(403, WRONG);
  await ensureUser(account);
  // Einmal-Token serverseitig erzeugen (es wird keine Mail verschickt) und
  // sofort in eine Sitzung im Browser-Cookie umwandeln.
  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: account.email,
  });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash)
    throw new HttpError(503, "Die Anmeldung ist gerade nicht möglich.");
  const db = await sessionDb();
  const verified = await db.auth.verifyOtp({
    type: "magiclink",
    token_hash: tokenHash,
  });
  if (verified.error || !verified.data.session)
    throw new HttpError(503, "Die Anmeldung ist gerade nicht möglich.");
  // Bewusst ohne Einladungs-/Eltern-Ablauf (completeLogin): direkt in die
  // Admin-Zentrale.
  return { ok: true, redirect: "/" };
}

// ---- Super-Admin-Verwaltung ----------------------------------------------

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
/** 32 zufällige Zeichen ohne Verwechsler (0/O, 1/l/I), ca. 186 Bit. */
export function generateAccessKey() {
  const limit = ALPHABET.length * Math.floor(256 / ALPHABET.length);
  let key = "";
  while (key.length < 32) {
    const bytes = crypto.getRandomValues(new Uint8Array(48));
    for (const b of bytes)
      if (b < limit && key.length < 32) key += ALPHABET[b % ALPHABET.length];
  }
  return key;
}

export const keyAdminSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("lock"), label: z.string().min(3).max(40) }),
  z.object({ action: z.literal("unlock"), label: z.string().min(3).max(40) }),
  z.object({ action: z.literal("rotate"), label: z.string().min(3).max(40) }),
]);
