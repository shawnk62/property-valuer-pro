import { createMiddleware } from "@tanstack/react-start";
import { getRequestHeader, setResponseStatus } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

async function verifySupabaseTokenOnServer(token: string): Promise<string | null> {
  const url = (
    process.env.VITE_SUPABASE_URL ||
    (import.meta.env?.VITE_SUPABASE_URL as string | undefined) ||
    ""
  ).trim();
  const anonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined) ||
    ""
  ).trim();

  if (!url || !anonKey) {
    throw new Error("Server authentication is not configured (missing Supabase env vars).");
  }

  const serverSupabase = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await serverSupabase.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

/**
 * Function middleware for TanStack Start server functions:
 * - Client side: automatically attaches the signed-in user's Supabase JWT.
 * - Server side: verifies the JWT via supabase.auth.getUser(token) and rejects
 *   unauthenticated requests with HTTP 401.
 */
export const requireSupabaseAuth = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    let token = "";
    try {
      const { data } = await supabase.auth.getSession();
      let session = data.session;
      if (session?.expires_at && session.expires_at - Date.now() / 1000 < 30) {
        const refreshed = await supabase.auth.refreshSession();
        if (!refreshed.error && refreshed.data.session) {
          session = refreshed.data.session;
        }
      }
      token = session?.access_token ?? "";
    } catch {
      token = "";
    }
    return next({
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  })
  .server(async ({ next }) => {
    const authHeader = getRequestHeader("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const token = match?.[1]?.trim() ?? "";

    if (!token) {
      setResponseStatus(401);
      throw new Error("Unauthorized: please sign in to use this feature.");
    }

    const userId = await verifySupabaseTokenOnServer(token);
    if (!userId) {
      setResponseStatus(401);
      throw new Error("Unauthorized: session expired or invalid. Please sign in again.");
    }

    return next({ context: { authUserId: userId } });
  });
