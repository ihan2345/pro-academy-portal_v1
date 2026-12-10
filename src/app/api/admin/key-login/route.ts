import { z } from "zod";
import { viewerRoute } from "@/lib/server/viewer";
import { featureManager } from "@/lib/server/platform-features";
import { HttpError, hashToken, requireOrigin } from "@/lib/server/security";
import { generateAccessKey, keyAdminSchema } from "@/lib/server/key-login";
export const dynamic = "force-dynamic";

// Schlüssel-Zugang (Release 069): nur Super-Admins. GET zeigt Status und
// letzte Ereignisse, POST sperrt, entsperrt oder erzeugt einen neuen
// Schlüssel. Der neue Klartext geht genau einmal an den Browser zurück und
// wird nirgends gespeichert (DB kennt nur den Hash).
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(request: Request) {
  try {
    if (request.method !== "GET") requireOrigin(request);
    const s = await featureManager();
    if (s.viewer) throw new HttpError(403, "Keine Berechtigung.");
    if (request.method === "POST") {
      const body = keyAdminSchema.parse(await request.json());
      let key: string | undefined;
      if (body.action === "rotate") {
        key = generateAccessKey();
        const { error } = await s.db.rpc("key_login_rotate", {
          p_label: body.label,
          p_hash: hashToken(key),
        });
        if (error) throw fail(error.message);
      } else {
        const { error } = await s.db.rpc("key_login_set_active", {
          p_label: body.label,
          p_active: body.action === "unlock",
        });
        if (error) throw fail(error.message);
      }
      return json({ ...(await overview(s.db)), ...(key ? { key } : {}) });
    }
    return json(await overview(s.db));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return json({ error: "Bitte Eingaben prüfen." }, 400);
    return json({ error: "Schlüssel-Zugang derzeit nicht verfügbar." }, 503);
  }
}
async function overview(db: Awaited<ReturnType<typeof featureManager>>["db"]) {
  const { data, error } = await db.rpc("key_login_overview");
  if (error) {
    if (/key_login_overview/.test(error.message)) return { ready: false };
    throw fail(error.message);
  }
  return { ready: true, ...data };
}
function fail(message = "") {
  if (message.includes("Forbidden"))
    return new HttpError(403, "Keine Berechtigung.");
  if (message.includes("KEY_LOGIN_UNKNOWN"))
    return new HttpError(404, "Dieses Schlüssel-Konto gibt es nicht.");
  return new HttpError(
    503,
    "Schlüssel-Zugang derzeit nicht verfügbar. Ist Release 069 ausgeführt?",
  );
}
export const GET = viewerRoute(handle);
export const POST = viewerRoute(handle);
