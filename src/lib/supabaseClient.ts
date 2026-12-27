import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseMode = Boolean(rawUrl && rawAnonKey);

export const supabase: SupabaseClient | null = isSupabaseMode
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

export const ALLOW_PAGES_GUEST_LOGIN =
  ((import.meta.env.VITE_ALLOW_GUEST_LOGIN as string | undefined)?.trim().toLowerCase() ?? 'true') !==
  'false';
