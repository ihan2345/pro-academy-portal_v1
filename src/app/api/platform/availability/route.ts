import { viewerRoute } from "@/lib/server/viewer";
import { sessionUser } from "@/lib/server/supabase";
import { paiVisibility } from "@/lib/server/pai/switch";
import { themeSwitchAllowed } from "@/lib/server/theme-switch";
export const dynamic = "force-dynamic";
type Visibility = { pai: boolean; mascot: boolean; theme: boolean };
const off: Visibility = { pai: false, mascot: false, theme: false };
const json = (visibility: Visibility, status = 200) =>
  Response.json(visibility, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
/** Visibility only: never exposes settings, permissions, user data or PAiLTON tools. */
export const GET = viewerRoute(async () => {
  try {
    const s = await sessionUser();
    if (!s?.role) return json(off, 401);
    const theme = await themeSwitchAllowed(s.role, !!s.viewer);
    if (s.customerStatus === "trial" || s.viewer)
      return json({ pai: false, mascot: false, theme });
    return json({ ...(await paiVisibility()), theme });
  } catch {
    return json(off, 503);
  }
});
