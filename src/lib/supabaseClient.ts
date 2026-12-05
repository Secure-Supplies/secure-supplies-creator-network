import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Browser Supabase client (anon key only — public by design,
 * protected by RLS). Reads VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY from the build environment; both values
 * come from Daniel's Supabase dashboard and are never hard-coded.
 *
 * The service-role key must NEVER be used here — it lives only in
 * netlify/lib/supabase.ts (server functions).
 */
let cached: SupabaseClient | null | undefined

export function hasLiveClient(): boolean {
  return getSupabaseClient() !== null
}

export function getSupabaseClient(): SupabaseClient | null {
  if (cached !== undefined) return cached
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !anonKey) {
    cached = null
    return cached
  }
  cached = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  })
  return cached
}
