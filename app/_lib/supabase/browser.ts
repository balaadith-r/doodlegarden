import { createBrowserClient } from "@supabase/ssr";

/**
 * Supabase in the browser. The session lives in cookies, so the server (sign-in
 * callback, account actions) reads the same one. One client per page: it
 * keeps the session fresh by itself while the tab is open.
 */
export function supabaseBrowser() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
}
