import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

/**
 * Supabase on the server as the visiting player, from their session cookie.
 * Make one per request. Writing cookies only works in Server Actions and Route
 * Handlers (where a refreshed session is saved); elsewhere it's skipped.
 */
export async function supabaseServer() {
  const cookieStore = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Rendering a page: cookies can't be written there.
        }
      },
    },
  });
}

/**
 * The signed-in player's id, checked on the server: getClaims verifies the
 * session's signature, so a forged cookie gets null. Never trust an id sent
 * from the browser.
 */
export async function signedInPlayer(): Promise<string | null> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ?? null;
}

/**
 * Supabase with the secret key: skips Row Level Security, so it can write what
 * players can't. Server only (this file can't be imported by browser code),
 * and only after the rules have been checked.
 */
export function supabaseAdmin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
