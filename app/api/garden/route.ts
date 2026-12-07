import { storeGarden } from "../../_lib/player-state";
import { signedInPlayer } from "../../_lib/supabase/server";

/**
 * The garden save sent as the page is hidden or closed (TODO 85). A server
 * action can't be sent with `keepalive`, so a request it starts may be cut
 * off when the tab closes or the phone locks; this one is. Same rules as the
 * saveGarden action (storeGarden), and the same answer.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return Response.json({ ok: false }, { status: 403 });
  const id = await signedInPlayer();
  if (!id) return Response.json({ ok: false }, { status: 401 });
  const placements: unknown = await request.json().catch(() => null);
  return Response.json(await storeGarden(id, placements));
}

/** Only this site's own pages may save, as Next.js checks for server actions (Origin against Host). */
function fromThisSite(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || !URL.canParse(origin)) return false;
  return new URL(origin).host === host;
}
