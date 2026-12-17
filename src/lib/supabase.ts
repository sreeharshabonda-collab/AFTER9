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
  pickup_room: string;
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
      'id, owner_id, name, pickup_room, operating_hours, is_open, vacation_mode, seller_model, approval_status'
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
  image_src: string;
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
      'id, store_id, name, pack_info, description, price_paise, physical_stock, reserved_stock, is_active, image_src, low_stock_threshold'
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
  stores: { name: string; pickup_room: string } | null;
}

export async function fetchSupabaseSellerOrders(): Promise<{
  orders: SupabaseSellerOrderRow[];
  error: string | null;
}> {
  if (!supabase) return { orders: [], error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('seller_orders')
    .select(
      'id, parent_order_id, store_id, seller_id, customer_id, status, subtotal_paise, buyer_fee_paise, payment_method, reserved_until, reminder_sent_at, completed_at, cancelled_at, expired_at, created_at, order_items(product_id, product_name_snapshot, pack_info_snapshot, quantity, unit_price_paise, line_total_paise), stores(name, pickup_room)'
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

export async function sellerUpsertProductInSupabase(params: {
  storeId: string;
  productId?: string;
  name: string;
  description: string;
  category: string;
  packInfo: string;
  pricePaise: number;
  lowStockThreshold: number;
  isActive: boolean;
  imageSrc: string;
}): Promise<{ productId: string | null; error: string | null }> {
  if (!supabase) return { productId: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_seller_upsert_product', {
    p_store_id: params.storeId,
    p_product_id: params.productId ?? null,
    p_name: params.name,
    p_description: params.description,
    p_category: params.category,
    p_pack_info: params.packInfo,
    p_price_paise: params.pricePaise,
    p_low_stock_threshold: params.lowStockThreshold,
    p_is_active: params.isActive,
    p_image_src: params.imageSrc,
  });
  if (error) return { productId: null, error: error.message };
  return { productId: typeof data === 'string' ? data : null, error: null };
}

export async function sellerArchiveProductInSupabase(params: {
  storeId: string;
  productId: string;
  archived: boolean;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_seller_archive_product', {
    p_store_id: params.storeId,
    p_product_id: params.productId,
    p_archived: params.archived,
  });
  return { error: error ? error.message : null };
}

export async function sellerAddStockBatchInSupabase(params: {
  storeId: string;
  productId: string;
  batchLabel: string;
  qty: number;
  totalCostPaise: number;
  purchaseDate: string;
  expiryDate?: string;
  paymentMethod?: 'cash' | 'upi_pickup' | 'non_cash';
  isTestInventory?: boolean;
}): Promise<{ batchId: string | null; error: string | null }> {
  if (!supabase) return { batchId: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_seller_add_stock_batch', {
    p_store_id: params.storeId,
    p_product_id: params.productId,
    p_batch_label: params.batchLabel,
    p_qty: params.qty,
    p_total_cost_paise: params.totalCostPaise,
    p_purchase_date: params.purchaseDate,
    p_expiry_date: params.expiryDate ?? null,
    p_payment_method: params.paymentMethod ?? 'cash',
    p_is_test_inventory: params.isTestInventory ?? false,
  });
  if (error) return { batchId: null, error: error.message };
  if (typeof data !== 'string' || !data) {
    return { batchId: null, error: 'Stock batch was not created in database' };
  }
  return { batchId: data, error: null };
}

export async function sellerAdjustStockInSupabase(params: {
  storeId: string;
  productId: string;
  movementType: 'damage' | 'expired_writeoff' | 'missing' | 'adjustment' | 'return';
  qtyDelta: number;
  notes?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_seller_adjust_stock', {
    p_store_id: params.storeId,
    p_product_id: params.productId,
    p_movement_type: params.movementType,
    p_qty_delta: params.qtyDelta,
    p_notes: params.notes ?? null,
  });
  return { error: error ? error.message : null };
}

export async function sellerAddExpenseInSupabase(params: {
  storeId: string;
  title: string;
  category: string;
  amountPaise: number;
  paymentMethod: 'cash' | 'upi_pickup';
  expenseDate: string;
  notes?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_seller_add_expense', {
    p_store_id: params.storeId,
    p_title: params.title,
    p_category: params.category,
    p_amount_paise: params.amountPaise,
    p_payment_method: params.paymentMethod,
    p_expense_date: params.expenseDate,
    p_notes: params.notes ?? null,
  });
  return { error: error ? error.message : null };
}

export async function sellerRecordOfflineSaleInSupabase(params: {
  storeId: string;
  productId: string;
  quantity: number;
  unitPricePaise: number;
  paymentMethod: 'cash' | 'upi_pickup';
  isPaid: boolean;
  customerLabel?: string;
  notes?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_seller_record_offline_sale', {
    p_store_id: params.storeId,
    p_product_id: params.productId,
    p_quantity: params.quantity,
    p_unit_price_paise: params.unitPricePaise,
    p_payment_method: params.paymentMethod,
    p_is_paid: params.isPaid,
    p_customer_label: params.customerLabel ?? null,
    p_notes: params.notes ?? null,
  });
  return { error: error ? error.message : null };
}

export async function applyForSellerInSupabase(params: {
  sellerType: 'business_seller' | 'casual_seller' | 'founder';
  storeName: string;
  pickupRoom: string;
  description?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_apply_for_seller', {
    p_seller_type: params.sellerType,
    p_store_name: params.storeName,
    p_pickup_room: params.pickupRoom,
    p_description: params.description ?? '',
  });
  return { error: error ? error.message : null };
}

export async function adminReviewSellerApplicationInSupabase(params: {
  applicationId: string;
  decision: 'approved' | 'rejected';
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_admin_review_seller_application', {
    p_application_id: params.applicationId,
    p_decision: params.decision,
  });
  return { error: error ? error.message : null };
}

export async function adminVerifyActivationPaymentInSupabase(
  activationRecordId: string,
  categoryIds: string[]
): Promise<{ storeId: string | null; error: string | null }> {
  if (!supabase) return { storeId: null, error: 'Supabase not configured' };
  if (categoryIds.length === 0) {
    return { storeId: null, error: 'At least one enabled category is required' };
  }
  const { data, error } = await supabase.rpc('rpc_admin_verify_activation_payment', {
    p_activation_record_id: activationRecordId,
    p_category_ids: categoryIds,
  });
  if (error) return { storeId: null, error: error.message };
  if (typeof data !== 'string' || !data) {
    return { storeId: null, error: 'Store was not created or activated in database' };
  }
  return { storeId: data, error: null };
}

export async function adminCreateStoreInSupabase(params: {
  name: string;
  ownerId: string;
  pickupRoom: string;
  sellerModel?: 'founder' | 'business_seller';
  categoryIds: string[];
}): Promise<{ storeId: string | null; error: string | null }> {
  if (!supabase) return { storeId: null, error: 'Supabase not configured' };
  if (params.categoryIds.length === 0) {
    return { storeId: null, error: 'At least one enabled category is required' };
  }
  const { data, error } = await supabase.rpc('rpc_admin_create_store', {
    p_name: params.name,
    p_owner_id: params.ownerId,
    p_pickup_room: params.pickupRoom,
    p_seller_model: params.sellerModel ?? 'business_seller',
    p_category_ids: params.categoryIds,
  });
  if (error) return { storeId: null, error: error.message };
  if (typeof data !== 'string' || !data) {
    return { storeId: null, error: 'Store was not created in database' };
  }
  return { storeId: data, error: null };
}

export async function adminAssignStoreOwnerInSupabase(params: {
  storeId: string;
  ownerId: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_admin_assign_store_owner', {
    p_store_id: params.storeId,
    p_owner_id: params.ownerId,
  });
  return { error: error ? error.message : null };
}

export async function adminSetUserSuspensionInSupabase(params: {
  userId: string;
  suspended: boolean;
  reason?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_admin_set_user_suspension', {
    p_user_id: params.userId,
    p_suspended: params.suspended,
    p_reason: params.reason ?? null,
  });
  return { error: error ? error.message : null };
}

export async function adminCreateCategoryInSupabase(params: {
  name: string;
  slug?: string;
}): Promise<{ categoryId: string | null; error: string | null }> {
  if (!supabase) return { categoryId: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_admin_create_category', {
    p_name: params.name,
    p_slug: params.slug ?? null,
  });
  if (error) return { categoryId: null, error: error.message };
  return { categoryId: typeof data === 'string' ? data : null, error: null };
}

export async function adminToggleCategoryInSupabase(params: {
  categoryId: string;
  isEnabled: boolean;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_admin_toggle_category', {
    p_category_id: params.categoryId,
    p_is_enabled: params.isEnabled,
  });
  return { error: error ? error.message : null };
}

export async function adminSetStoreCategoryInSupabase(params: {
  storeId: string;
  categoryId: string;
  assigned: boolean;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_admin_set_store_category', {
    p_store_id: params.storeId,
    p_category_id: params.categoryId,
    p_assigned: params.assigned,
  });
  return { error: error ? error.message : null };
}

export async function adminSetEmergencyClosureInSupabase(params: {
  closed: boolean;
  reason?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_admin_set_emergency_closure', {
    p_closed: params.closed,
    p_reason: params.reason ?? null,
  });
  return { error: error ? error.message : null };
}

export async function sellerAddReceivableInSupabase(params: {
  storeId: string;
  customerIdentifier: string;
  originalDate: string;
  originalAmountPaise: number;
  notes?: string;
}): Promise<{ receivableId: string | null; error: string | null }> {
  if (!supabase) return { receivableId: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_seller_add_receivable', {
    p_store_id: params.storeId,
    p_customer_identifier: params.customerIdentifier,
    p_original_date: params.originalDate,
    p_original_amount_paise: params.originalAmountPaise,
    p_notes: params.notes ?? null,
  });
  if (error) return { receivableId: null, error: error.message };
  return { receivableId: typeof data === 'string' ? data : null, error: null };
}

export async function sellerRecordReceivableRepaymentInSupabase(params: {
  storeId: string;
  receivableId: string;
  amountPaise: number;
  paymentMethod: 'cash' | 'upi_pickup';
  notes?: string;
}): Promise<{ repaymentId: string | null; error: string | null }> {
  if (!supabase) return { repaymentId: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_seller_record_receivable_repayment', {
    p_store_id: params.storeId,
    p_receivable_id: params.receivableId,
    p_amount_paise: params.amountPaise,
    p_payment_method: params.paymentMethod,
    p_notes: params.notes ?? null,
  });
  if (error) return { repaymentId: null, error: error.message };
  return { repaymentId: typeof data === 'string' ? data : null, error: null };
}

export async function submitActivationPaymentInSupabase(params: {
  paymentMethod: 'cash' | 'upi_pickup';
  transactionRef?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_submit_activation_payment', {
    p_payment_method: params.paymentMethod,
    p_transaction_ref: params.transactionRef ?? null,
  });
  return { error: error ? error.message : null };
}

export async function sellerUpdateStoreSettingsInSupabase(params: {
  storeId: string;
  isOpen: boolean;
  vacationMode: boolean;
  operatingHours: string;
  pickupRoom: string;
  reopeningDate?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_seller_update_store_settings', {
    p_store_id: params.storeId,
    p_is_open: params.isOpen,
    p_vacation_mode: params.vacationMode,
    p_operating_hours: params.operatingHours,
    p_pickup_room: params.pickupRoom,
    p_reopening_date: params.reopeningDate ?? null,
  });
  return { error: error ? error.message : null };
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export async function uploadProductImageInSupabase(
  storeId: string,
  file: File
): Promise<{ url: string | null; error: string | null }> {
  if (!supabase) return { url: null, error: 'Supabase not configured' };
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { url: null, error: 'Only JPEG, PNG, and WebP images are allowed' };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { url: null, error: 'Image must be 2 MB or smaller' };
  }
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const safePath = `${storeId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error: uploadErr } = await supabase.storage
    .from('product-images')
    .upload(safePath, file, { cacheControl: '3600', upsert: false });
  if (uploadErr) return { url: null, error: uploadErr.message };
  const { data } = supabase.storage.from('product-images').getPublicUrl(safePath);
  return { url: data.publicUrl, error: null };
}

export interface SupabaseChampionsRow {
  display_name: string;
  score: number;
  is_me: boolean;
}

export interface SupabaseChampionsData {
  communityContributors: SupabaseChampionsRow[];
  topRetailSellers: SupabaseChampionsRow[];
  topOneTimeSellers: SupabaseChampionsRow[];
  popularProducts: { product_id: string; name: string; image_src: string; units_sold: number }[];
}

export async function fetchSupabaseChampionsLeaderboard(
  period: 'weekly' | 'monthly' | 'all_time'
): Promise<{ data: SupabaseChampionsData | null; error: string | null }> {
  if (!supabase) return { data: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_get_champions_leaderboard', {
    p_period: period,
  });
  if (error || !data) {
    return { data: null, error: error ? error.message : 'No leaderboard data returned' };
  }
  const raw = data as {
    community_contributors?: SupabaseChampionsRow[];
    top_retail_sellers?: SupabaseChampionsRow[];
    top_onetime_sellers?: SupabaseChampionsRow[];
    popular_products?: SupabaseChampionsData['popularProducts'];
  };
  return {
    data: {
      communityContributors: raw.community_contributors ?? [],
      topRetailSellers: raw.top_retail_sellers ?? [],
      topOneTimeSellers: raw.top_onetime_sellers ?? [],
      popularProducts: raw.popular_products ?? [],
    },
    error: null,
  };
}

export async function adminRemoveSellerInSupabase(
  storeId: string,
  reason?: string
): Promise<{ cancelledOrders: number; unpublishedProducts: number; error: string | null }> {
  if (!supabase) return { cancelledOrders: 0, unpublishedProducts: 0, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_admin_remove_seller', {
    p_store_id: storeId,
    p_reason: reason ?? 'Removed by Super Admin',
  });
  const payload = (data ?? {}) as { cancelled_orders?: number; unpublished_products?: number };
  return {
    cancelledOrders: payload.cancelled_orders ?? 0,
    unpublishedProducts: payload.unpublished_products ?? 0,
    error: error ? error.message : null,
  };
}

export async function adminReactivateSellerInSupabase(
  storeId: string,
  reason?: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_admin_reactivate_seller', {
    p_store_id: storeId,
    p_reason: reason ?? 'Reactivated by Super Admin',
  });
  return { error: error ? error.message : null };
}

export async function updateOwnProfileInSupabase(params: {
  userId: string;
  displayName: string;
  hostelBlock?: string;
  leaderboardOptIn: boolean;
  leaderboardAlias?: string;
}): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase
    .from('profiles')
    .update({
      display_name: params.displayName.trim(),
      hostel_block: params.hostelBlock?.trim() || null,
      leaderboard_opt_in: params.leaderboardOptIn,
      leaderboard_alias: params.leaderboardAlias?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.userId);
  return { error: error ? error.message : null };
}

export async function uploadResaleImageInSupabase(
  userId: string,
  file: File
): Promise<{ url: string | null; error: string | null }> {
  if (!supabase) return { url: null, error: 'Supabase not configured' };
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { url: null, error: 'Only JPEG, PNG, and WebP images are allowed' };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { url: null, error: 'Image must be 2 MB or smaller' };
  }
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const safePath = `resale/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error: uploadErr } = await supabase.storage
    .from('product-images')
    .upload(safePath, file, { cacheControl: '3600', upsert: false });
  if (uploadErr) return { url: null, error: uploadErr.message };
  const { data } = supabase.storage.from('product-images').getPublicUrl(safePath);
  return { url: data.publicUrl, error: null };
}

export async function resaleCreateListingInSupabase(params: {
  title: string;
  description: string;
  category: string;
  condition: string;
  defectDisclosure: string;
  missingAccessories: string;
  pricingMode: 'fixed' | 'negotiable';
  pricePaise: number;
  imageSrc: string;
  pickupZone: string;
}): Promise<{ id: string | null; error: string | null }> {
  if (!supabase) return { id: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_resale_create_listing', {
    p_title: params.title,
    p_description: params.description,
    p_category: params.category,
    p_condition: params.condition,
    p_defect_disclosure: params.defectDisclosure,
    p_missing_accessories: params.missingAccessories,
    p_pricing_mode: params.pricingMode,
    p_price_paise: params.pricePaise,
    p_image_src: params.imageSrc,
    p_pickup_zone: params.pickupZone,
  });
  return { id: (data as string) ?? null, error: error ? error.message : null };
}

export async function resaleRemoveListingInSupabase(
  listingId: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_resale_remove_listing', {
    p_listing_id: listingId,
  });
  return { error: error ? error.message : null };
}

export async function resalePlaceOfferInSupabase(
  listingId: string,
  offeredPaise: number
): Promise<{ id: string | null; error: string | null }> {
  if (!supabase) return { id: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_resale_place_offer', {
    p_listing_id: listingId,
    p_offered_paise: offeredPaise,
  });
  return { id: (data as string) ?? null, error: error ? error.message : null };
}

export async function resaleRespondOfferInSupabase(
  offerId: string,
  action: 'accept' | 'reject' | 'counter',
  counterPaise?: number
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_resale_respond_offer', {
    p_offer_id: offerId,
    p_action: action,
    p_counter_paise: counterPaise ?? null,
  });
  return { error: error ? error.message : null };
}

export async function resaleWithdrawOfferInSupabase(
  offerId: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('rpc_resale_withdraw_offer', {
    p_offer_id: offerId,
  });
  return { error: error ? error.message : null };
}

export async function sellerRecordCapitalOrWithdrawalInSupabase(params: {
  storeId: string;
  kind: 'capital_contribution' | 'owner_withdrawal' | 'balance_adjustment';
  paymentMethod: 'cash' | 'upi_pickup';
  amountPaise: number;
  direction?: 'credit' | 'debit';
  notes?: string;
}): Promise<{ id: string | null; error: string | null }> {
  if (!supabase) return { id: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rpc_seller_record_capital_or_withdrawal', {
    p_store_id: params.storeId,
    p_kind: params.kind,
    p_payment_method: params.paymentMethod,
    p_amount_paise: params.amountPaise,
    p_direction: params.direction ?? 'credit',
    p_notes: params.notes ?? null,
  });
  return { id: (data as string) ?? null, error: error ? error.message : null };
}

export async function fetchSupabaseOnboardingAndCatalogData() {
  if (!supabase) return null;
  const [cats, storeCats, apps, acts, batches, offSales, expenses, ledger, receivables, resaleListings, resaleOffers] = await Promise.all([
    supabase.from('categories').select('id, name, icon_name, is_enabled'),
    supabase.from('store_categories').select('store_id, category_id'),
    supabase
      .from('seller_applications')
      .select('id, applicant_id, store_name, seller_model, pickup_room, description, status, created_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('seller_activation_records')
      .select(
        'id, applicant_id, seller_type, application_status, activation_fee_paise, is_exempt, exemption_reason, activation_status, payment_method, transaction_reference, paid_at, verified_at, verifying_admin_id, activated_at, created_at'
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('inventory_batches')
      .select('id, product_id, store_id, batch_label, initial_qty, remaining_qty, unit_cost_paise, is_test_inventory, expiry_date, created_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('offline_sales')
      .select('id, store_id, seller_id, product_id, product_name_snapshot, quantity, unit_price_paise, total_paise, payment_method, is_paid, customer_label, notes, sold_at')
      .order('sold_at', { ascending: false }),
    supabase
      .from('seller_expenses')
      .select('id, store_id, seller_id, title, category, amount_paise, expense_date, notes, created_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('financial_ledger')
      .select('id, store_id, seller_id, entry_type, payment_method, amount_paise, direction, reference_type, reference_id, notes, occurred_at')
      .order('occurred_at', { ascending: false }),
    supabase
      .from('offline_receivables')
      .select('id, store_id, seller_id, customer_label, offline_sale_id, original_amount_paise, amount_received_paise, status, due_date, notes, created_at, updated_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('casual_resale_listings')
      .select('id, seller_id, title, description, category, condition, defect_disclosure, missing_accessories, pricing_mode, price_paise, image_src, pickup_zone, approval_status, listing_status, created_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('casual_offers')
      .select('id, listing_id, buyer_id, offered_paise, counter_paise, status, history, created_at')
      .order('created_at', { ascending: false }),
  ]);
  return {
    categories: cats.error ? null : (cats.data ?? []),
    storeCategories: storeCats.error ? null : (storeCats.data ?? []),
    sellerApplications: apps.error ? null : (apps.data ?? []),
    sellerActivationRecords: acts.error ? null : (acts.data ?? []),
    inventoryBatches: batches.error ? null : (batches.data ?? []),
    offlineSales: offSales.error ? null : (offSales.data ?? []),
    sellerExpenses: expenses.error ? null : (expenses.data ?? []),
    financialLedger: ledger.error ? null : (ledger.data ?? []),
    offlineReceivables: receivables.error ? null : (receivables.data ?? []),
    casualResaleListings: resaleListings.error ? null : (resaleListings.data ?? []),
    casualOffers: resaleOffers.error ? null : (resaleOffers.data ?? []),
  };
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
