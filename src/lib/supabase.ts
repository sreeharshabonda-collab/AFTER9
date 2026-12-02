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

export interface SupabaseStoreRow {
  id: string;
  owner_id: string;
  name: string;
  room_number: string;
  operating_hours: string;
  is_open: boolean;
  vacation_mode: boolean;
  seller_model: 'founder' | 'business_seller';
  approval_status: 'pending_approval' | 'approved' | 'rejected' | 'changes_requested';
}

/** Fetches store ownership and status from PostgreSQL `public.stores` */
export async function fetchSupabaseStores(): Promise<{
  stores: SupabaseStoreRow[];
  error: string | null;
}> {
  if (!supabase) return { stores: [], error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('stores')
    .select(
      'id, owner_id, name, room_number, operating_hours, is_open, vacation_mode, seller_model, approval_status'
    );

  if (error) return { stores: [], error: error.message };
  return { stores: (data as SupabaseStoreRow[]) ?? [], error: null };
}

export interface SupabaseProductRow {
  id: string;
  store_id: string;
  name: string;
  pack_info: string;
  description: string | null;
  price_paise: number;
  physical_stock: number;
  reserved_stock: number;
  is_active: boolean;
  image_url: string;
  low_stock_threshold: number;
}

export async function fetchSupabaseProducts(): Promise<{
  products: SupabaseProductRow[];
  error: string | null;
}> {
  if (!supabase) return { products: [], error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('products')
    .select(
      'id, store_id, name, pack_info, description, price_paise, physical_stock, reserved_stock, is_active, image_url, low_stock_threshold'
    );
  if (error) return { products: [], error: error.message };
  return { products: (data as SupabaseProductRow[]) ?? [], error: null };
}

export interface SupabaseOrderItemRow {
  product_id: string;
  product_name_snapshot: string;
  pack_info_snapshot: string;
  quantity: number;
  unit_price_paise: number;
  line_total_paise: number;
}

export interface SupabaseSellerOrderRow {
  id: string;
  parent_order_id: string;
  store_id: string;
  seller_id: string;
  customer_id: string;
  status: 'reserved' | 'completed' | 'cancelled' | 'expired';
  subtotal_paise: number;
  buyer_fee_paise: number;
  payment_method: 'cash' | 'upi_pickup';
  reserved_until: string;
  reminder_sent_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  expired_at: string | null;
  created_at: string;
  order_items: SupabaseOrderItemRow[];
  stores: { name: string; room_number: string } | null;
}

export async function fetchSupabaseSellerOrders(): Promise<{
  orders: SupabaseSellerOrderRow[];
  error: string | null;
}> {
  if (!supabase) return { orders: [], error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('seller_orders')
    .select(
      'id, parent_order_id, store_id, seller_id, customer_id, status, subtotal_paise, buyer_fee_paise, payment_method, reserved_until, reminder_sent_at, completed_at, cancelled_at, expired_at, created_at, order_items(product_id, product_name_snapshot, pack_info_snapshot, quantity, unit_price_paise, line_total_paise), stores(name, room_number)'
    )
    .order('created_at', { ascending: false });
  if (error) return { orders: [], error: error.message };
  return { orders: (data as unknown as SupabaseSellerOrderRow[]) ?? [], error: null };
}

export interface SupabasePaymentRecordRow {
  id: string;
  seller_order_id: string;
  seller_id: string;
  amount_paise: number;
  payment_method: 'cash' | 'upi_pickup';
  verification_status: 'verified';
  transaction_reference: string | null;
  completed_at: string;
}

export async function fetchSupabasePaymentRecords(): Promise<{
  payments: SupabasePaymentRecordRow[];
  error: string | null;
}> {
  if (!supabase) return { payments: [], error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('payment_records')
    .select(
      'id, seller_order_id, seller_id, amount_paise, payment_method, verification_status, transaction_reference, completed_at'
    )
    .order('completed_at', { ascending: false });
  if (error) return { payments: [], error: error.message };
  return { payments: (data as SupabasePaymentRecordRow[]) ?? [], error: null };
}

export async function confirmOrderInSupabase(params: {
  userId: string;
  cartItems: Array<{ productId: string; quantity: number }>;
  idempotencyKey: string;
  paymentMethod: 'cash' | 'upi_pickup';
}): Promise<{ orderId: string | null; error: string | null }> {
  if (!supabase) return { orderId: null, error: 'Supabase not configured' };
  if (params.cartItems.length === 0) {
    return { orderId: null, error: 'Shopping bag is empty' };
  }

  const { data: cartRow, error: cartErr } = await supabase
    .from('carts')
    .upsert({ customer_id: params.userId, updated_at: new Date().toISOString() }, { onConflict: 'customer_id' })
    .select('id')
    .single();
  if (cartErr || !cartRow) {
    return { orderId: null, error: cartErr?.message ?? 'Failed to initialize cart in Supabase' };
  }

  const { error: delErr } = await supabase.from('cart_items').delete().eq('cart_id', cartRow.id);
  if (delErr) return { orderId: null, error: delErr.message };

  const { error: insErr } = await supabase.from('cart_items').insert(
    params.cartItems.map((ci) => ({
      cart_id: cartRow.id,
      product_id: ci.productId,
      quantity: ci.quantity,
    }))
  );
  if (insErr) return { orderId: null, error: insErr.message };

  const { data, error } = await supabase.rpc('rpc_confirm_order', {
    p_idempotency_key: params.idempotencyKey,
    p_payment_method: params.paymentMethod,
  });
  if (error) return { orderId: null, error: error.message };
  const result = data as { order_id?: string } | null;
  return { orderId: result?.order_id ?? null, error: null };
}

export async function fetchMyPickupCodeInSupabase(sellerOrderId: string): Promise<{
  code: string | null;
  error: string | null;
}> {
  if (!supabase) return { code: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_get_my_pickup_code', {
    p_seller_order_id: sellerOrderId,
  });
  if (error) return { code: null, error: error.message };
  return { code: typeof data === 'string' ? data : null, error: null };
}

export async function completeSellerOrderInSupabase(params: {
  sellerOrderId: string;
  paymentMethod: 'cash' | 'upi_pickup';
  pickupCode: string;
  reference?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const cleanPin = params.pickupCode.trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    return { error: 'Pickup PIN must be a 4-digit number' };
  }
  const { data, error } = await supabase.rpc('rpc_complete_seller_order', {
    p_seller_order_id: params.sellerOrderId,
    p_payment_method: params.paymentMethod,
    p_pickup_code: cleanPin,
    p_reference: params.reference ?? null,
  });
  if (error) return { error: error.message };
  const res = data as { ok?: boolean; error?: string; attempt_count?: number } | null;
  if (res && res.ok === false) {
    return {
      error: res.error || 'Incorrect 4-digit pickup code',
    };
  }
  return { error: null };
}

export async function cancelSellerOrderInSupabase(sellerOrderId: string): Promise<{
  error: string | null;
}> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_cancel_seller_order', {
    p_seller_order_id: sellerOrderId,
  });
  return { error: error ? error.message : null };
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
