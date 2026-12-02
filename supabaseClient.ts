import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function readSupabaseEnv(keys: readonly string[]): string {
  const globalProc = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  if (globalProc?.env) {
    for (const key of keys) {
      const val = globalProc.env[key];
      if (typeof val === 'string' && val.trim()) {
        return val.trim();
      }
    }
  }

  const metaEnv = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  )?.env;
  if (metaEnv) {
    for (const key of keys) {
      const val = metaEnv[key];
      if (typeof val === 'string' && val.trim()) {
        return val.trim();
      }
    }
  }

  return '';
}

const supabaseUrl = readSupabaseEnv(['VITE_SUPABASE_URL', 'SUPABASE_URL']);
const supabaseAnonKey = readSupabaseEnv(['VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY']);

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabaseAnonKey && /^https?:\/\/.+/i.test(supabaseUrl),
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;

export function getSupabaseConfigSummary(): {
  configured: boolean;
  urlHost: string | null;
} {
  if (!isSupabaseConfigured) {
    return { configured: false, urlHost: null };
  }
  try {
    return {
      configured: true,
      urlHost: new URL(supabaseUrl).host,
    };
  } catch {
    return { configured: false, urlHost: null };
  }
}

export async function loginWithEdgeFunction(username: string, passwordHash: string) {
  if (!isSupabaseConfigured) {
    return { success: false, error: 'Supabase is not configured.' };
  }
  try {
    const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/auth-login`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supabaseAnonKey}`,
        apikey: supabaseAnonKey,
      },
      body: JSON.stringify({ username, passwordHash }),
    });

    const result = (await response.json()) as { user?: unknown; error?: string };
    if (!response.ok) {
      throw new Error(result.error || 'Authentication failed.');
    }

    return { success: true, user: result.user };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Authentication failed.';
    return { success: false, error: message };
  }
}