export type NavTab = 'shop' | 'resale' | 'champions' | 'orders' | 'profile';

export type SellerPortalTab =
  | 'overview'
  | 'live_orders'
  | 'products'
  | 'inventory'
  | 'offline_sales'
  | 'accounts'
  | 'store_settings';

export type AdminDashboardTab =
  | 'overview'
  | 'approvals'
  | 'users'
  | 'seller_management'
  | 'stores_products'
  | 'categories'
  | 'activation_fees'
  | 'onetime_fees'
  | 'platform_finance'
  | 'casual_moderation'
  | 'leaderboards'
  | 'complaints'
  | 'audit_logs'
  | 'settings';

export type PaymentMethod = 'cash' | 'upi_pickup';

export type LedgerPaymentMethod = PaymentMethod | 'non_cash';

export type UserRole =
  | 'visitor'
  | 'student_buyer'
  | 'casual_seller'
  | 'business_seller'
  | 'founder'
  | 'super_admin';

export type RegistrationStatus =
  | 'visitor'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'changes_requested'
  | 'suspended';

export type ApprovalState =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'changes_requested'
  | 'suspended'
  | 'revoked';

export type ActivationStatus =
  | 'not_applicable'
  | 'pending_approval'
  | 'pending_payment'
  | 'pending_verification'
  | 'verified'
  | 'activated'
  | 'rejected'
  | 'refunded'
  | 'exempt';

export type ApprovalCategory =
  | 'customer_registration'
  | 'business_seller_application'
  | 'casual_seller_application'
  | 'activation_fee_verification'
  | 'new_store_request'
  | 'category_expansion'
  | 'new_product_request'
  | 'product_modification'
  | 'price_change'
  | 'resale_listing'
  | 'pickup_location_change'
  | 'account_reactivation';

export type DateFilterPreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'all_time'
  | 'custom';

export type LeaderboardPeriod = 'weekly' | 'monthly' | 'all_time';

export interface Category {
  id: string;
  name: string;
  iconName: string;
  imageUrl?: string;
  isEnabled: boolean;
  createdAtMs: number;
}

export interface ProductPriceHistoryEntry {
  id: string;
  productId: string;
  storeId: Store['id'];
  oldPricePaise: number;
  newPricePaise: number;
  changedBy: string;
  changedAtMs: number;
}

export interface LeaderboardEvent {
  id: string;
  eventType: 'buyer_checkout' | 'retail_sale' | 'resale_sale' | 'product_unit_sold';
  actorId: string;
  productId?: string;
  referenceId: string;
  unitsCount: number;
  isExcluded: boolean;
  exclusionReason?: string;
  occurredAtMs: number;
}

export interface LeaderboardConfig {
  enabledCategories: {
    topBuyers: boolean;
    topRetailSellers: boolean;
    topOneTimeSellers: boolean;
    popularProducts: boolean;
  };
  hiddenUserIds: string[];
}

export interface ProductRequestItem {
  id: string;
  requesterId: string;
  requesterName: string;
  title: string;
  categoryId: string;
  maxBudgetPaise: number;
  voterIds: string[];
  createdAtMs: number;
}

export interface UserProfile {
  id: string;
  displayName: string;
  campusEmail: string;
  avatarUrl?: string;
  hostelBlock?: string;
  role: UserRole;
  studentVerified: boolean;
  registrationStatus: RegistrationStatus;
  isSuspended: boolean;
  suspensionReason?: string;
  rejectionReason?: string;
  leaderboardOptIn: boolean;
  leaderboardAlias?: string;
  notifyOrders?: boolean;
  ownedStoreId?: string;
}

export interface CustomerRegistration {
  id: string;
  userId: string;
  displayName: string;
  campusEmail: string;
  hostelBlock?: string;
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested';
  decisionReason?: string;
  reviewedBy?: string;
  reviewedAtMs?: number;
  createdAtMs: number;
}

export interface SellerActivationRecord {
  id: string;
  applicantId: string;
  sellerType: 'business_seller' | 'casual_seller' | 'founder';
  applicationStatus: ApprovalState;
  activationFeePaise: 0 | 4900;
  isExempt: boolean;
  exemptionReason?: string;
  activationStatus: ActivationStatus;
  paymentMethod?: PaymentMethod;
  transactionReference?: string;
  paidAtMs?: number;
  verifiedAtMs?: number;
  verifyingAdminId?: string;
  receiptReference?: string;
  activatedAtMs?: number;
  refundStatus: 'none' | 'requested' | 'refunded';
  createdAtMs: number;
}

export interface PlatformActivationLedgerEntry {
  id: string;
  activationRecordId: string;
  applicantId: string;
  entryKind: 'activation_receipt' | 'exemption' | 'refund';
  amountPaise: number;
  paymentMethod: PaymentMethod | 'exempt';
  receiptReference?: string;
  verifiedBy?: string;
  notes?: string;
  createdAtMs: number;
}

export interface ApprovalRequest {
  id: string;
  category: ApprovalCategory;
  applicantId: string;
  targetId: string;
  title: string;
  summary: string;
  status: ApprovalState;
  decisionReason?: string;
  decidedBy?: string;
  decidedAtMs?: number;
  history: { status: ApprovalState; reason?: string; by?: string; atMs: number }[];
  createdAtMs: number;
}

export interface ProductRevision {
  id: string;
  productId: string;
  storeId: string;
  sellerId: string;
  proposedName: string;
  proposedDescription: string;
  proposedPricePaise: number;
  proposedImageSrc: string;
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested';
  decisionReason?: string;
  reviewedBy?: string;
  reviewedAtMs?: number;
  createdAtMs: number;
}

export interface CasualResaleListing {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  description: string;
  category: string;
  condition: 'new' | 'like_new' | 'good' | 'fair';
  defectDisclosure: string;
  missingAccessories: string;
  pricingMode: 'fixed' | 'negotiable';
  pricePaise: number;
  imageSrc: string;
  pickupZone: string;
  approvalStatus: ApprovalState;
  listingStatus: 'active' | 'reserved' | 'sold' | 'withdrawn' | 'removed' | 'archived';
  withdrawnAtMs?: number;
  createdAtMs: number;
}

export interface CasualOffer {
  id: string;
  listingId: string;
  buyerId: string;
  buyerName: string;
  offeredPaise: number;
  counterPaise?: number;
  status: 'pending' | 'countered' | 'accepted' | 'rejected' | 'withdrawn';
  history: { actor: 'buyer' | 'seller'; action: string; amountPaise?: number; atMs: number }[];
  withdrawnAtMs?: number;
  createdAtMs: number;
}

export interface ResaleTransaction {
  id: string;
  listingId: string;
  listingTitle: string;
  sellerId: string;
  buyerId: string;
  finalAgreedPaise: number;
  buyerFeePaise: 0;
  oneTimeSellerFeePaise: 0 | 1900;
  paymentMethod: PaymentMethod;
  pickupLocation: string;
  pickupAppointment: string;
  pickupCode: string;
  status: 'reserved' | 'completed' | 'cancelled';
  cancellationReason?: string;
  completedAtMs?: number;
  createdAtMs: number;
}

export interface OneTimeFeeRecord {
  id: string;
  sellerId: string;
  listingId: string;
  transactionId: string;
  finalSellingPricePaise: number;
  feePaise: 0 | 1900;
  paymentStatus:
    | 'not_applicable'
    | 'pending_payment'
    | 'pending_verification'
    | 'verified'
    | 'exempt'
    | 'refunded';
  isExempt: boolean;
  exemptionReason?: string;
  paymentMethod?: PaymentMethod;
  verifiedAtMs?: number;
  verifyingAdminId?: string;
  receiptReference?: string;
  createdAtMs: number;
}

export interface PlatformExpense {
  id: string;
  title: string;
  amountPaise: number;
  recordedBy: string;
  notes?: string;
  createdAtMs: number;
}

export interface ComplaintRecord {
  id: string;
  reporterId: string;
  targetType: string;
  targetId: string;
  reason: string;
  status: 'open' | 'in_review' | 'resolved' | 'dismissed';
  resolutionNotes?: string;
  resolvedBy?: string;
  createdAtMs: number;
}

export interface Store {
  id: string;
  ownerId: string;
  name: string;
  roomNumber: string;
  assignedCategories: string[];
  sellerModel: 'founder' | 'business_seller';
  approvalStatus: ApprovalState;
  isOpen: boolean;
  vacationMode: boolean;
  reopeningDate?: string;
  operatingHours: string;
  lowStockDefaultThreshold: number;
  notifyNewOrder: boolean;
  notifyLowStock: boolean;
  businessTimezone: string;
  openingCashPaise: number;
  openingUpiPaise: number;
  description: string;
}

export interface Product {
  id: string;
  storeId: string;
  name: string;
  description: string;
  brand?: string;
  sku?: string;
  category: string;
  packInfo: string;
  /** Stored strictly as integer paise (1 INR = 100 paise) */
  pricePaise: number;
  physicalStock: number;
  reservedStock: number;
  lowStockThreshold: number;
  approvalStatus: ApprovalState;
  isActive: boolean;
  isArchived: boolean;
  isTestInventory: boolean;
  imageSrc: string;
  cutoutMode: 'dark' | 'light' | 'blue-pack';
}

export interface InventoryBatch {
  id: string;
  productId: string;
  storeId: string;
  batchNumber: string;
  supplierName?: string;
  invoiceRef?: string;
  receiptUrl?: string;
  purchaseDate: string;
  expiryDate?: string;
  outerPacks?: number;
  unitsPerPack?: number;
  initialQty: number;
  remainingQty: number;
  totalCostPaise: number;
  deliveryChargePaise: number;
  voucherDiscountPaise: number;
  otherExpensePaise: number;
  allocatedLandedCostPaise: number;
  unitCostPaise: number;
  damagedQty: number;
  expiredQty: number;
  isTestInventory: boolean;
  createdAtMs: number;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface OrderLineItem {
  productId: string;
  name: string;
  packInfo: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface SellerOrder {
  id: string;
  parentOrderId: string;
  storeId: string;
  sellerId: string;
  customerId: string;
  storeName: string;
  roomNumber: string;
  items: OrderLineItem[];
  subtotalPaise: number;
  buyerFeePaise: 0;
  paymentMethod: PaymentMethod;
  status: 'reserved' | 'completed' | 'cancelled' | 'expired';
  reservedUntilMs: number;
  reminderSentAtMs: number | null;
  completedAtMs: number | null;
  cancelledAtMs: number | null;
  expiredAtMs: number | null;
  createdAtMs: number;
}

export interface PickupVerificationRecord {
  sellerOrderId: string;
  customerId: string;
  codeHash: string;
  plainCode: string;
  attemptCount: number;
  lockedUntilMs: number | null;
  consumedAtMs: number | null;
  verifiedBy: string | null;
}

export interface PaymentRecord {
  id: string;
  sellerOrderId: string;
  sellerId: string;
  amountPaise: number;
  paymentMethod: PaymentMethod;
  verificationStatus: 'verified';
  transactionReference?: string;
  cogsPaise: number | null;
  completedAtMs: number;
}

export interface OfflineSale {
  id: string;
  storeId: string;
  sellerId: string;
  productId: string;
  productNameSnapshot: string;
  quantity: number;
  unitPricePaise: number;
  totalPaise: number;
  cogsPaise: number | null;
  paymentMethod: PaymentMethod;
  isPaid: boolean;
  customerLabel?: string;
  notes?: string;
  soldAtMs: number;
}

export interface SellerExpense {
  id: string;
  storeId: string;
  sellerId: string;
  title: string;
  category: string;
  amountPaise: number;
  paymentMethod: PaymentMethod;
  expenseDate: string;
  notes?: string;
  attachmentName?: string;
  createdAtMs: number;
}

export type FinancialLedgerEntryType =
  | 'capital_contribution'
  | 'purchase'
  | 'online_sale'
  | 'offline_sale'
  | 'cogs'
  | 'operating_expense'
  | 'cash_receipt'
  | 'upi_receipt'
  | 'receivable_collection'
  | 'inventory_loss'
  | 'refund'
  | 'return_reversal'
  | 'platform_fee_liability'
  | 'owner_withdrawal'
  | 'balance_adjustment';

export interface FinancialLedgerEntry {
  id: string;
  storeId: string;
  sellerId: string;
  entryType: FinancialLedgerEntryType;
  paymentMethod: LedgerPaymentMethod;
  amountPaise: number;
  direction: 'credit' | 'debit';
  referenceType: string;
  referenceId: string;
  reversalOfId?: string;
  notes?: string;
  occurredAtMs: number;
}

export interface OfflineReceivable {
  id: string;
  storeId: string;
  sellerId: string;
  customerIdentifier: string;
  originalDate: string;
  originalAmountPaise: number;
  amountReceivedPaise: number;
  settlementDate?: string;
  notes?: string;
  createdAtMs: number;
}

export interface ReceivableRepayment {
  id: string;
  receivableId: string;
  storeId: string;
  sellerId: string;
  amountPaise: number;
  paymentMethod: PaymentMethod;
  repaidAtMs: number;
  notes?: string;
}

export interface SaleRefund {
  id: string;
  storeId: string;
  sellerId: string;
  sellerOrderId: string;
  refundAmountPaise: number;
  cogsReversedPaise: number;
  paymentMethod: PaymentMethod;
  reason: string;
  restockReturned: boolean;
  createdAtMs: number;
}

export interface SellerApplication {
  id: string;
  applicantId: string;
  storeName: string;
  sellerModel: 'founder' | 'business_seller' | 'casual_seller';
  pickupRoom: string;
  description: string;
  requestedCategories?: string[];
  status: ApprovalState;
  agreedPricingTerms: boolean;
  reviewedBy?: string;
  reviewedAtMs?: number;
  createdAtMs: number;
}

export interface InventoryMovement {
  id: string;
  productId: string;
  storeId: string;
  movementType:
    | 'seed'
    | 'restock'
    | 'reserve'
    | 'release'
    | 'sale'
    | 'adjustment'
    | 'damage'
    | 'expired_writeoff'
    | 'missing'
    | 'return'
    | 'offline_sale';
  quantityDelta: number;
  unitCostPaise?: number;
  referenceType: string;
  referenceId: string;
  actorId: string | null;
  notes?: string;
  createdAtMs: number;
}

export interface AppNotification {
  id: string;
  userId: string;
  sellerOrderId: string | null;
  kind:
    | 'order_reserved'
    | 'pickup_reminder_7m'
    | 'order_expired'
    | 'order_completed'
    | 'order_cancelled'
    | 'approval_decision'
    | 'activation_verified';
  title: string;
  body: string;
  isRead: boolean;
  createdAtMs: number;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  action: string;
  targetTable: string;
  targetId: string;
  metadata: Record<string, unknown>;
  createdAtMs: number;
}
