import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase client configuration.
 *
 * The URL and publishable (public, safe-to-expose) key are baked in. Publishable
 * keys are designed to be shipped in browsers; database access is controlled by
 * Row Level Security policies (see docs/SECURITY_PLAN.md and the
 * docs/SUPABASE_*.sql files).
 *
 * The old single shared document table (`luma_store`) is gone; the app reads and
 * writes the per-table schema through src/data/remoteAdapter.ts.
 */
const URL = 'https://dymkqaxrnmiveshhakan.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_pklhCJqPaGCGsp8CYES7-g_5mFPVFH8';

export const cloudEnabled = Boolean(URL && PUBLISHABLE_KEY);

export const supabase: SupabaseClient | null = cloudEnabled
  ? createClient(URL, PUBLISHABLE_KEY, {
      // Supabase Auth session (access + refresh token) persists on the device so
      // a signed-in user stays signed in across reloads. This is not a password.
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null;
