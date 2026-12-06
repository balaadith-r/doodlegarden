import { NextResponse } from "next/server";
import { supabaseServer } from "../../_lib/supabase/server";

/**
 * Google sends the player back here after "Continue with Google" (by way of
 * Supabase). The one-time code becomes a session cookie, then the player goes
 * on to the Me page: their profile, or Fill in some details if they're new.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  // Only paths on this site, so the link can't send players elsewhere.
  const next = url.searchParams.get("next") ?? "/me";
  const path = next.startsWith("/") && !next.startsWith("//") ? next : "/me";

  // Behind Vercel's load balancer the original address is in x-forwarded-host.
  const forwardedHost = request.headers.get("x-forwarded-host");
  const origin = process.env.NODE_ENV !== "development" && forwardedHost ? `https://${forwardedHost}` : url.origin;

  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${path}`);
  }
  return NextResponse.redirect(`${origin}/me?signin=failed`);
}
