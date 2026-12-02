import { AuthChangeEvent, Session, SupabaseClient, createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY
) as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

// Only public anon key is ever used on the client; service_role is strictly prohibited here.
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

function getSafeRedirectUrl(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/';
  return `${window.location.origin}/`;
}

export async function signInWithGoogle(): Promise<{ error: string | null }> {
  if (!supabase) {
    return {
      error:
        'Supabase Google OAuth is not configured yet (.env missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).',
    };
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: getSafeRedirectUrl(),
      scopes: 'openid email profile',
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  return { error: error ? error.message : null };
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function getSupabaseSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

export function subscribeSupabaseAuth(
  callback: (event: AuthChangeEvent, session: Session | null) => void
): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}

export interface SupabaseProfileRow {
  id: string;
  display_name: string;
  campus_email: string;
  avatar_url: string | null;
  hostel_block: string | null;
  role: 'student_buyer' | 'casual_seller' | 'business_seller' | 'founder' | 'super_admin';
  student_verified: boolean;
  registration_status: 'visitor' | 'pending_approval' | 'approved' | 'rejected' | 'changes_requested' | 'suspended';
  is_suspended: boolean;
  suspension_reason: string | null;
  leaderboard_opt_in: boolean;
  leaderboard_alias: string | null;
}

/**
 * Retrieves the authenticated user's persistent profile from PostgreSQL `public.profiles`.
 * Never assigns `super_admin` from client code.
 */
export async function fetchSupabaseProfile(userId: string): Promise<{
  profile: SupabaseProfileRow | null;
  error: string | null;
}> {
  if (!supabase) return { profile: null, error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, display_name, campus_email, avatar_url, hostel_block, role, student_verified, registration_status, is_suspended, suspension_reason, leaderboard_opt_in, leaderboard_alias'
    )
    .eq('id', userId)
    .maybeSingle();

  if (error) return { profile: null, error: error.message };
  return { profile: (data as SupabaseProfileRow | null) ?? null, error: null };
}

/** Super Admin: fetch genuine database-backed profiles (excluding dev placeholders) */
export async function fetchAllSupabaseProfiles(): Promise<{
  profiles: SupabaseProfileRow[];
  error: string | null;
}> {
  if (!supabase) return { profiles: [], error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, display_name, campus_email, avatar_url, hostel_block, role, student_verified, registration_status, is_suspended, suspension_reason, leaderboard_opt_in, leaderboard_alias'
    )
    .not('campus_email', 'like', '%@ak.local')
    .order('created_at', { ascending: false });

  if (error) return { profiles: [], error: error.message };
  return { profiles: (data as SupabaseProfileRow[]) ?? [], error: null };
}

export interface MfaStatusSummary {
  currentLevel: string | null;
  nextLevel: string | null;
  verifiedTotpFactorId: string | null;
  error: string | null;
}

export async function getSupabaseMfaStatus(): Promise<MfaStatusSummary> {
  if (!supabase) {
    return { currentLevel: null, nextLevel: null, verifiedTotpFactorId: null, error: 'Supabase not configured' };
  }
  const [aalRes, factorsRes] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (aalRes.error) {
    return { currentLevel: null, nextLevel: null, verifiedTotpFactorId: null, error: aalRes.error.message };
  }
  if (factorsRes.error) {
    return {
      currentLevel: aalRes.data.currentLevel,
      nextLevel: aalRes.data.nextLevel,
      verifiedTotpFactorId: null,
      error: factorsRes.error.message,
    };
  }
  const verifiedTotp = factorsRes.data.totp.find((f) => f.status === 'verified') ?? null;
  return {
    currentLevel: aalRes.data.currentLevel,
    nextLevel: aalRes.data.nextLevel,
    verifiedTotpFactorId: verifiedTotp?.id ?? null,
    error: null,
  };
}

export async function enrollSupabaseTotpMfa(): Promise<{
  factorId: string | null;
  qrCode: string | null;
  secret: string | null;
  error: string | null;
}> {
  if (!supabase) return { factorId: null, qrCode: null, secret: null, error: 'Supabase not configured' };

  // Clean up any stale unverified TOTP factors before enrolling a fresh one
  const existing = await supabase.auth.mfa.listFactors();
  if (!existing.error && existing.data?.all) {
    for (const f of existing.data.all) {
      if ((f.status as string) === 'unverified') {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `AK Super Admin ${Date.now().toString().slice(-4)}`,
  });
  if (error || !data) {
    return { factorId: null, qrCode: null, secret: null, error: error?.message ?? 'MFA enrollment failed' };
  }
  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
    error: null,
  };
}

export async function verifySupabaseTotpMfa(
  factorId: string,
  code: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code: code.trim(),
  });
  return { error: error ? error.message : null };
}
