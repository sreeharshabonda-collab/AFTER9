import {
  DEMO_USERS,
  INITIAL_CATEGORIES,
  INITIAL_PRODUCTS,
  PROHIBITED_CATEGORIES,
  STORES,
  getAvailableStock,
} from '../data/mockData';
import { MARKETPLACE_RULES } from '../config/brand';
import {
  PortfolioTimeframe,
  allocatePurchaseCosts,
  buildPortfolioHistorySeries,
  computeAccountingSummary,
  computeBusinessIntelligence,
  computeBusinessPortfolio,
  computePeriodProfitLoss,
  computeProductHoldings,
  getDateRangeBounds,
} from './accountingEngine';
import {
  AppNotification,
  ApprovalCategory,
  ApprovalRequest,
  ApprovalState,
  AuditLogEntry,
  CartItem,
  CasualOffer,
  CasualResaleListing,
  Category,
  ComplaintRecord,
  CustomerRegistration,
  DateFilterPreset,
  FinancialLedgerEntry,
  InventoryBatch,
  InventoryMovement,
  LeaderboardConfig,
  LeaderboardEvent,
  LeaderboardPeriod,
  OfflineReceivable,
  OfflineSale,
  OneTimeFeeRecord,
  OrderLineItem,
  PaymentMethod,
  PaymentRecord,
  PickupVerificationRecord,
  PlatformActivationLedgerEntry,
  PlatformExpense,
  Product,
  ProductPriceHistoryEntry,
  ProductRequestItem,
  ProductRevision,
  ReceivableRepayment,
  ResaleTransaction,
  SaleRefund,
  SellerActivationRecord,
  SellerApplication,
  SellerExpense,
  SellerOrder,
  Store,
  UserProfile,
} from '../types/marketplace';

export const ENGINE_STORAGE_KEY = 'ak_marketplace_phase7_v1';

export interface MarketplaceState {
  users: Record<string, UserProfile>;
  stores: Store[];
  categories: Category[];
  products: Product[];
  productPriceHistory: ProductPriceHistoryEntry[];
  leaderboardEvents: LeaderboardEvent[];
  leaderboardConfig: LeaderboardConfig;
  productRequests: ProductRequestItem[];
  inventoryBatches: InventoryBatch[];
  cartsByUser: Record<string, CartItem[]>;
  parentOrders: {
    id: string;
    idempotencyKey: string;
    customerId: string;
    totalPaise: number;
    buyerFeePaise: 0;
    createdAtMs: number;
  }[];
  sellerOrders: SellerOrder[];
  pickupVerifications: Record<string, PickupVerificationRecord>;
  paymentRecords: PaymentRecord[];
  offlineSales: OfflineSale[];
  sellerExpenses: SellerExpense[];
  sellerApplications: SellerApplication[];
  financialLedger: FinancialLedgerEntry[];
  offlineReceivables: OfflineReceivable[];
  receivableRepayments: ReceivableRepayment[];
  saleRefunds: SaleRefund[];
  customerRegistrations: CustomerRegistration[];
  sellerActivationRecords: SellerActivationRecord[];
  platformActivationLedger: PlatformActivationLedgerEntry[];
  approvalRequests: ApprovalRequest[];
  productRevisions: ProductRevision[];
  casualResaleListings: CasualResaleListing[];
  casualOffers: CasualOffer[];
  resaleTransactions: ResaleTransaction[];
  oneTimeFeeRecords: OneTimeFeeRecord[];
  platformExpenses: PlatformExpense[];
  savedResaleIdsByUser: Record<string, string[]>;
  complaints: ComplaintRecord[];
  emergencyClosed: boolean;
  emergencyReason?: string;
  inventoryMovements: InventoryMovement[];
  notifications: AppNotification[];
  auditLogs: AuditLogEntry[];
}

export interface SellerOverviewMetrics {
  todayCompletedSalesCount: number;
  todayRevenuePaise: number;
  todayRealizedProfitPaise: number | null;
  pendingOrdersCount: number;
  availableInventoryUnits: number;
  reservedInventoryUnits: number;
  lowStockProducts: Product[];
  outstandingPlatformFeePaise: number;
  completedOnlineMonthPaise: number;
  offlineSalesMonthPaise: number;
  totalExpensesPaise: number;
}

export function calculateOneTimeSellerFeePaise(finalSalePricePaise: number): 0 {
  if (!Number.isInteger(finalSalePricePaise) || finalSalePricePaise < 0) {
    throw new Error('Final sale price must be a non-negative integer in paise');
  }
  return 0; // Free one-time resale policy
}

function hashPickupCode(code: string): string {
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) {
    h ^= code.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a:${(h >>> 0).toString(16)}`;
}

function generateFourDigitCode(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(1000 + (arr[0] % 9000));
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function isSameLocalDay(aMs: number, bMs: number): boolean {
  const da = new Date(aMs);
  const db = new Date(bMs);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

export function createInitialMarketplaceState(): MarketplaceState {
  const now = Date.now();
  const initialBatches: InventoryBatch[] = INITIAL_PRODUCTS.map((p) => ({
    id: `batch-seed-${p.id}`,
    productId: p.id,
    storeId: p.storeId,
    batchNumber: 'DEV-TEST-BATCH-01',
    purchaseDate: new Date(now).toISOString().slice(0, 10),
    initialQty: p.physicalStock,
    remainingQty: p.physicalStock,
    totalCostPaise: 0, // Test inventory has no real cost until seller logs actual purchase
    deliveryChargePaise: 0,
    voucherDiscountPaise: 0,
    otherExpensePaise: 0,
    allocatedLandedCostPaise: 0,
    unitCostPaise: 0,
    damagedQty: 0,
    expiredQty: 0,
    isTestInventory: true,
    createdAtMs: now,
  }));

  return {
    users: {
      [DEMO_USERS.buyer.id]: { ...DEMO_USERS.buyer },
      [DEMO_USERS.buyer2.id]: { ...DEMO_USERS.buyer2 },
      [DEMO_USERS.sellerBiscuits.id]: { ...DEMO_USERS.sellerBiscuits },
      [DEMO_USERS.sellerMaggi.id]: { ...DEMO_USERS.sellerMaggi },
      [DEMO_USERS.admin.id]: { ...DEMO_USERS.admin },
    },
    stores: STORES.map((s) => ({ ...s, assignedCategories: [...s.assignedCategories] })),
    categories: INITIAL_CATEGORIES.map((c) => ({ ...c })),
    products: INITIAL_PRODUCTS.map((p) => ({ ...p })),
    productPriceHistory: [],
    leaderboardEvents: [],
    leaderboardConfig: {
      enabledCategories: {
        topBuyers: true,
        topRetailSellers: true,
        topOneTimeSellers: true,
        popularProducts: true,
      },
      hiddenUserIds: [],
    },
    productRequests: [],
    inventoryBatches: initialBatches,
    cartsByUser: {},
    parentOrders: [],
    sellerOrders: [],
    pickupVerifications: {},
    paymentRecords: [],
    offlineSales: [],
    sellerExpenses: [],
    sellerApplications: STORES.map((s) => ({
      id: `app-${s.id}`,
      applicantId: s.ownerId,
      storeName: s.name,
      sellerModel: s.sellerModel,
      pickupRoom: s.roomNumber,
      description: s.description,
      status: s.approvalStatus,
      agreedPricingTerms: true,
      reviewedBy: DEMO_USERS.admin.id,
      reviewedAtMs: now,
      createdAtMs: now,
    })),
    financialLedger: [],
    offlineReceivables: [],
    receivableRepayments: [],
    saleRefunds: [],
    customerRegistrations: [],
    sellerActivationRecords: [
      ...STORES.map((s) => ({
        id: `act-${s.ownerId}`,
        applicantId: s.ownerId,
        sellerType: s.sellerModel,
        applicationStatus: 'approved' as ApprovalState,
        activationFeePaise: 4900 as const,
        isExempt: false,
        activationStatus: 'activated' as const,
        paymentMethod: 'upi_pickup' as const,
        receiptReference: `AK-ACT-${s.id.toUpperCase()}`,
        verifiedAtMs: now,
        verifyingAdminId: DEMO_USERS.admin.id,
        activatedAtMs: now,
        refundStatus: 'none' as const,
        createdAtMs: now,
      })),
    ],
    platformActivationLedger: [],
    approvalRequests: [],
    productRevisions: [],
    casualResaleListings: [],
    casualOffers: [],
    resaleTransactions: [],
    oneTimeFeeRecords: [],
    platformExpenses: [],
    savedResaleIdsByUser: {},
    complaints: [],
    emergencyClosed: false,
    inventoryMovements: [],
    notifications: [],
    auditLogs: [],
  };
}

export class MarketplaceEngine {
  private state: MarketplaceState;
  private persistToStorage: boolean;

  constructor(initialState?: MarketplaceState, persistToStorage = false) {
    this.persistToStorage = persistToStorage;
    if (initialState) {
      this.state = initialState;
    } else if (persistToStorage && typeof window !== 'undefined') {
      this.state = this.loadFromStorage() ?? createInitialMarketplaceState();
    } else {
      this.state = createInitialMarketplaceState();
    }
  }

  private loadFromStorage(): MarketplaceState | null {
    try {
      const raw = window.localStorage.getItem(ENGINE_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as MarketplaceState;
    } catch {
      return null;
    }
  }

  private saveToStorage() {
    if (!this.persistToStorage || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(ENGINE_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota errors
    }
  }

  public getState(): MarketplaceState {
    return this.state;
  }

  private assertStoreOwner(actorId: string, storeId: Store['id']): Store {
    const store = this.state.stores.find((s) => s.id === storeId);
    if (!store) throw new Error('Store not found');
    if (store.ownerId !== actorId) {
      throw new Error('Unauthorized: you do not own this store');
    }
    return store;
  }

  /** Consumes earliest-expiring non-expired eligible batches first (FEFO) */
  private consumeBatchesFEFO(productId: string, qty: number, allowExpired = false): number | null {
    let remainingToDeduct = qty;
    let totalCostPaise = 0;
    let hasKnownCost = false;
    const todayIso = new Date().toISOString().slice(0, 10);

    const eligible = this.state.inventoryBatches
      .filter((b) => {
        if (b.productId !== productId || b.remainingQty <= 0) return false;
        if (!allowExpired && b.expiryDate && b.expiryDate < todayIso) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.expiryDate && b.expiryDate) {
          return a.expiryDate.localeCompare(b.expiryDate);
        }
        if (a.expiryDate) return -1;
        if (b.expiryDate) return 1;
        return a.createdAtMs - b.createdAtMs;
      });

    for (const batch of eligible) {
      if (remainingToDeduct <= 0) break;
      const take = Math.min(batch.remainingQty, remainingToDeduct);
      batch.remainingQty -= take;
      remainingToDeduct -= take;
      if (batch.unitCostPaise > 0) {
        hasKnownCost = true;
        totalCostPaise += take * batch.unitCostPaise;
      }
    }

    return hasKnownCost ? totalCostPaise : null;
  }

  private appendLedgerEntry(entry: Omit<FinancialLedgerEntry, 'id'>): FinancialLedgerEntry {
    const record: FinancialLedgerEntry = {
      id: `led-${entry.occurredAtMs}-${Math.random().toString(36).slice(2, 7)}`,
      ...entry,
    };
    this.state.financialLedger.unshift(record);
    return record;
  }

  public getCart(userId: string): CartItem[] {
    return this.state.cartsByUser[userId] ?? [];
  }

  /** Adding to bag NEVER reserves stock */
  public addToCart(userId: string, productId: string, delta = 1): CartItem[] {
    const product = this.state.products.find((p) => p.id === productId);
    if (!product || !product.isActive || product.isArchived) {
      throw new Error('Product is unavailable');
    }

    const available = getAvailableStock(product);
    const current = this.getCart(userId);
    const existing = current.find((i) => i.productId === productId);
    const nextQty = (existing?.quantity ?? 0) + delta;

    if (nextQty <= 0) {
      this.state.cartsByUser[userId] = current.filter((i) => i.productId !== productId);
    } else {
      const clamped = Math.min(available, nextQty);
      if (clamped <= 0) {
        throw new Error(`No available stock for ${product.name}`);
      }
      if (existing) {
        this.state.cartsByUser[userId] = current.map((i) =>
          i.productId === productId ? { ...i, quantity: clamped } : i
        );
      } else {
        this.state.cartsByUser[userId] = [...current, { productId, quantity: clamped }];
      }
    }

    this.saveToStorage();
    return this.getCart(userId);
  }

  public removeFromCart(userId: string, productId: string): CartItem[] {
    this.state.cartsByUser[userId] = this.getCart(userId).filter(
      (i) => i.productId !== productId
    );
    this.saveToStorage();
    return this.getCart(userId);
  }

  public setCustomerVerified(userId: string, verified: boolean) {
    const user = this.state.users[userId];
    if (!user) throw new Error('User not found');
    user.studentVerified = verified;
    this.saveToStorage();
  }

  /** Authoritative maintenance tick: 7th-minute reminders & 8-minute expiry */
  public runMaintenanceTick(nowMs = Date.now()): { expiredIds: string[]; remindedIds: string[] } {
    const expiredIds: string[] = [];
    const remindedIds: string[] = [];
    const reminderLeadMs = MARKETPLACE_RULES.reminderTriggerSecondsRemaining * 1000;

    for (const so of this.state.sellerOrders) {
      if (so.status !== 'reserved') continue;

      if (nowMs > so.reservedUntilMs) {
        so.status = 'expired';
        so.expiredAtMs = nowMs;

        for (const item of so.items) {
          const prod = this.state.products.find((p) => p.id === item.productId);
          if (prod) {
            prod.reservedStock = Math.max(0, prod.reservedStock - item.quantity);
            this.state.inventoryMovements.unshift({
              id: `mov-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
              productId: prod.id,
              storeId: so.storeId,
              movementType: 'release',
              quantityDelta: item.quantity,
              referenceType: 'seller_order_expired',
              referenceId: so.id,
              actorId: null,
              createdAtMs: nowMs,
            });
          }
        }

        this.state.notifications.unshift(
          {
            id: `notif-exp-c-${so.id}`,
            userId: so.customerId,
            sellerOrderId: so.id,
            kind: 'order_expired',
            title: 'Reservation Expired',
            body: `Your 8-minute hold at ${so.storeName} expired and stock was restored.`,
            isRead: false,
            createdAtMs: nowMs,
          },
          {
            id: `notif-exp-s-${so.id}`,
            userId: so.sellerId,
            sellerOrderId: so.id,
            kind: 'order_expired',
            title: 'Order Expired',
            body: `Order ${so.id} expired after 8 minutes; reserved stock released.`,
            isRead: false,
            createdAtMs: nowMs,
          }
        );

        this.state.auditLogs.unshift({
          id: `aud-${nowMs}-${so.id}`,
          actorId: null,
          action: 'order_expired',
          targetTable: 'seller_orders',
          targetId: so.id,
          metadata: { storeId: so.storeId },
          createdAtMs: nowMs,
        });

        expiredIds.push(so.id);
      } else if (so.reminderSentAtMs === null && so.reservedUntilMs - nowMs <= reminderLeadMs) {
        so.reminderSentAtMs = nowMs;
        // Phase 7: Eligible leaderboard events (skip self-purchases; 1 buyer_checkout per parentOrderId)
    if (so.customerId !== so.sellerId) {
      const buyerRef = `buyer:${so.parentOrderId}`;
      if (!this.state.leaderboardEvents.some((e) => e.referenceId === buyerRef)) {
        this.state.leaderboardEvents.push({
          id: `lb-${nowMs}-b-${so.parentOrderId}`,
          eventType: 'buyer_checkout',
          actorId: so.customerId,
          referenceId: buyerRef,
          unitsCount: 1,
          isExcluded: false,
          occurredAtMs: nowMs,
        });
      }
      this.state.leaderboardEvents.push({
        id: `lb-${nowMs}-s-${so.id}`,
        eventType: 'retail_sale',
        actorId: so.sellerId,
        referenceId: `retail:${so.id}`,
        unitsCount: 1,
        isExcluded: false,
        occurredAtMs: nowMs,
      });
      for (const item of so.items) {
        this.state.leaderboardEvents.push({
          id: `lb-${nowMs}-p-${so.id}-${item.productId}`,
          eventType: 'product_unit_sold',
          actorId: so.sellerId,
          productId: item.productId,
          referenceId: `prod:${so.id}:${item.productId}`,
          unitsCount: item.quantity,
          isExcluded: false,
          occurredAtMs: nowMs,
        });
      }
    }

    this.state.notifications.unshift({
          id: `notif-7m-${so.id}`,
          userId: so.customerId,
          sellerOrderId: so.id,
          kind: 'pickup_reminder_7m',
          title: '1 Minute Left to Pick Up',
          body: `Head to ${so.storeName} (${so.roomNumber}) with your 4-digit pickup code.`,
          isRead: false,
          createdAtMs: nowMs,
        });
        remindedIds.push(so.id);
      }
    }

    if (expiredIds.length > 0 || remindedIds.length > 0) {
      this.saveToStorage();
    }
    return { expiredIds, remindedIds };
  }

  /** Atomic order confirmation from persistent cart */
  public confirmOrder(params: {
    customerId: string;
    idempotencyKey: string;
    paymentMethod: PaymentMethod;
    nowMs?: number;
  }): { parentOrderId: string; sellerOrders: SellerOrder[]; idempotentReplay: boolean } {
    const nowMs = params.nowMs ?? Date.now();
    this.runMaintenanceTick(nowMs);

    const existingParent = this.state.parentOrders.find(
      (o) => o.idempotencyKey === params.idempotencyKey
    );
    if (existingParent) {
      const existingSubs = this.state.sellerOrders.filter(
        (so) => so.parentOrderId === existingParent.id
      );
      return {
        parentOrderId: existingParent.id,
        sellerOrders: existingSubs,
        idempotentReplay: true,
      };
    }

    if (this.state.emergencyClosed) {
      throw new Error(
        this.state.emergencyReason || 'Marketplace is temporarily closed by Super Admin'
      );
    }

    const customer = this.state.users[params.customerId];
    if (!customer || !customer.studentVerified || customer.isSuspended || customer.registrationStatus !== 'approved') {
      throw new Error('Verified student account required (account unverified or suspended)');
    }

    const cart = this.getCart(params.customerId);
    if (cart.length === 0) {
      throw new Error('Shopping bag is empty');
    }

    let totalPaise = 0;
    const resolvedByStore = new Map<Store['id'], OrderLineItem[]>();

    for (const ci of cart) {
      const product = this.state.products.find((p) => p.id === ci.productId);
      if (!product || !product.isActive || product.isArchived || product.approvalStatus !== 'approved') {
        throw new Error('One or more products are unavailable or pending approval');
      }
      const store = this.state.stores.find((s) => s.id === product.storeId);
      if (
        !store ||
        store.approvalStatus !== 'approved' ||
        !store.isOpen ||
        store.vacationMode
      ) {
        throw new Error(`${store?.name ?? 'Store'} is currently closed`);
      }
      const available = getAvailableStock(product);
      if (available < ci.quantity) {
        throw new Error(`Insufficient available stock for ${product.name}`);
      }

      const lineTotalPaise = product.pricePaise * ci.quantity;
      totalPaise += lineTotalPaise;

      const list = resolvedByStore.get(store.id) ?? [];
      list.push({
        productId: product.id,
        name: product.name,
        packInfo: product.packInfo,
        quantity: ci.quantity,
        unitPricePaise: product.pricePaise,
        lineTotalPaise,
      });
      resolvedByStore.set(store.id, list);
    }

    const parentOrderId = `ORD-${this.state.parentOrders.length + 1001}`;
    const reservedUntilMs = nowMs + MARKETPLACE_RULES.reservationDurationSeconds * 1000;

    this.state.parentOrders.unshift({
      id: parentOrderId,
      idempotencyKey: params.idempotencyKey,
      customerId: params.customerId,
      totalPaise,
      buyerFeePaise: 0,
      createdAtMs: nowMs,
    });

    const createdSellerOrders: SellerOrder[] = [];

    for (const [storeId, items] of resolvedByStore.entries()) {
      const store = this.state.stores.find((s) => s.id === storeId)!;
      const subtotalPaise = items.reduce((s, i) => s + i.lineTotalPaise, 0);
      const soId = `SO-${this.state.sellerOrders.length + createdSellerOrders.length + 101}`;
      const plainCode = generateFourDigitCode();

      const sellerOrder: SellerOrder = {
        id: soId,
        parentOrderId,
        storeId: store.id,
        sellerId: store.ownerId,
        customerId: params.customerId,
        storeName: store.name,
        roomNumber: store.roomNumber,
        items,
        subtotalPaise,
        buyerFeePaise: 0,
        paymentMethod: params.paymentMethod,
        status: 'reserved',
        reservedUntilMs,
        reminderSentAtMs: null,
        completedAtMs: null,
        cancelledAtMs: null,
        expiredAtMs: null,
        createdAtMs: nowMs,
      };

      this.state.sellerOrders.unshift(sellerOrder);
      createdSellerOrders.push(sellerOrder);

      this.state.pickupVerifications[soId] = {
        sellerOrderId: soId,
        customerId: params.customerId,
        codeHash: hashPickupCode(plainCode),
        plainCode,
        attemptCount: 0,
        lockedUntilMs: null,
        consumedAtMs: null,
        verifiedBy: null,
      };

      for (const item of items) {
        const prod = this.state.products.find((p) => p.id === item.productId)!;
        prod.reservedStock += item.quantity;
        this.state.inventoryMovements.unshift({
          id: `mov-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
          productId: prod.id,
          storeId: store.id,
          movementType: 'reserve',
          quantityDelta: -item.quantity,
          referenceType: 'seller_order',
          referenceId: soId,
          actorId: params.customerId,
          createdAtMs: nowMs,
        });
      }

      this.state.notifications.unshift(
        {
          id: `notif-res-${soId}`,
          userId: params.customerId,
          sellerOrderId: soId,
          kind: 'order_reserved',
          title: 'Reserved for 8 Minutes',
          body: `${store.name} (${store.roomNumber}) items held. Pay at pickup.`,
          isRead: false,
          createdAtMs: nowMs,
        },
        {
          id: `notif-res-s-${soId}`,
          userId: store.ownerId,
          sellerOrderId: soId,
          kind: 'order_reserved',
          title: 'New Incoming Order',
          body: `Order ${soId} reserved for 8 minutes (${items.length} item line(s)).`,
          isRead: false,
          createdAtMs: nowMs,
        }
      );
    }

    this.state.cartsByUser[params.customerId] = [];
    this.state.auditLogs.unshift({
      id: `aud-${nowMs}-${parentOrderId}`,
      actorId: params.customerId,
      action: 'order_confirmed',
      targetTable: 'orders',
      targetId: parentOrderId,
      metadata: { totalPaise, sellerOrderCount: createdSellerOrders.length },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return { parentOrderId, sellerOrders: createdSellerOrders, idempotentReplay: false };
  }

  public getCustomerPickupCode(requesterId: string, sellerOrderId: string): string {
    const pv = this.state.pickupVerifications[sellerOrderId];
    if (!pv || pv.customerId !== requesterId) {
      throw new Error('Unauthorized to access pickup code');
    }
    return pv.plainCode;
  }

  public cancelSellerOrder(params: {
    actorId: string;
    sellerOrderId: string;
    nowMs?: number;
  }): SellerOrder {
    const nowMs = params.nowMs ?? Date.now();
    this.runMaintenanceTick(nowMs);

    const so = this.state.sellerOrders.find((o) => o.id === params.sellerOrderId);
    if (!so) throw new Error('Seller order not found');

    if (so.customerId !== params.actorId && so.sellerId !== params.actorId) {
      throw new Error('Unauthorized to cancel this order');
    }
    if (so.status !== 'reserved') {
      throw new Error(`Cannot cancel order in status: ${so.status}`);
    }

    so.status = 'cancelled';
    so.cancelledAtMs = nowMs;

    for (const item of so.items) {
      const prod = this.state.products.find((p) => p.id === item.productId);
      if (prod) {
        prod.reservedStock = Math.max(0, prod.reservedStock - item.quantity);
        this.state.inventoryMovements.unshift({
          id: `mov-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
          productId: prod.id,
          storeId: so.storeId,
          movementType: 'release',
          quantityDelta: item.quantity,
          referenceType: 'seller_order_cancelled',
          referenceId: so.id,
          actorId: params.actorId,
          createdAtMs: nowMs,
        });
      }
    }

    this.state.notifications.unshift({
      id: `notif-can-${so.id}`,
      userId: so.customerId,
      sellerOrderId: so.id,
      kind: 'order_cancelled',
      title: 'Order Cancelled',
      body: `Your reservation at ${so.storeName} was cancelled and stock released.`,
      isRead: false,
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return so;
  }

  /** Seller-only rate-limited pickup verification & atomic completion (works even if store later closed) */
  public completeSellerOrder(params: {
    sellerId: string;
    sellerOrderId: string;
    paymentMethod: PaymentMethod;
    pickupCode: string;
    transactionReference?: string;
    nowMs?: number;
  }): { sellerOrder: SellerOrder; paymentRecord: PaymentRecord } {
    const nowMs = params.nowMs ?? Date.now();
    this.runMaintenanceTick(nowMs);

    const so = this.state.sellerOrders.find((o) => o.id === params.sellerOrderId);
    if (!so) throw new Error('Order not found');

    if (so.sellerId !== params.sellerId) {
      throw new Error('Only the assigned seller can complete this order');
    }
    if (so.status === 'expired') {
      throw new Error('Reservation expired before pickup completion');
    }
    if (so.status === 'completed') {
      throw new Error('Order already completed (code replay blocked)');
    }
    if (so.status !== 'reserved') {
      throw new Error('Order is not active');
    }

    const pv = this.state.pickupVerifications[so.id];
    if (!pv || pv.consumedAtMs !== null) {
      throw new Error('Pickup code already consumed');
    }

    if (pv.lockedUntilMs !== null && pv.lockedUntilMs > nowMs) {
      throw new Error('Too many incorrect pickup code attempts. Locked for 15 minutes.');
    }

    if (pv.codeHash !== hashPickupCode(params.pickupCode.trim())) {
      pv.attemptCount += 1;
      if (pv.attemptCount >= 5) {
        pv.lockedUntilMs = nowMs + 15 * 60 * 1000;
      }
      this.state.auditLogs.unshift({
        id: `aud-fail-${nowMs}-${so.id}`,
        actorId: params.sellerId,
        action: 'pickup_code_failed',
        targetTable: 'pickup_verifications',
        targetId: so.id,
        metadata: { attemptCount: pv.attemptCount },
        createdAtMs: nowMs,
      });
      this.saveToStorage();
      throw new Error('Incorrect 4-digit pickup code');
    }

    pv.consumedAtMs = nowMs;
    pv.verifiedBy = params.sellerId;

    so.status = 'completed';
    so.paymentMethod = params.paymentMethod;
    so.completedAtMs = nowMs;

    let totalCogsPaise = 0;
    let hasKnownCost = false;

    for (const item of so.items) {
      const prod = this.state.products.find((p) => p.id === item.productId)!;
      prod.physicalStock = Math.max(0, prod.physicalStock - item.quantity);
      prod.reservedStock = Math.max(0, prod.reservedStock - item.quantity);

      const itemCogs = this.consumeBatchesFEFO(prod.id, item.quantity);
      if (itemCogs !== null) {
        hasKnownCost = true;
        totalCogsPaise += itemCogs;
      }

      this.state.inventoryMovements.unshift({
        id: `mov-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        productId: prod.id,
        storeId: so.storeId,
        movementType: 'sale',
        quantityDelta: -item.quantity,
        referenceType: 'seller_order_completed',
        referenceId: so.id,
        actorId: params.sellerId,
        createdAtMs: nowMs,
      });
    }

    const paymentRecord: PaymentRecord = {
      id: `pay-${nowMs}-${so.id}`,
      sellerOrderId: so.id,
      sellerId: params.sellerId,
      amountPaise: so.subtotalPaise,
      paymentMethod: params.paymentMethod,
      verificationStatus: 'verified',
      transactionReference: params.transactionReference,
      cogsPaise: hasKnownCost ? totalCogsPaise : null,
      completedAtMs: nowMs,
    };
    this.state.paymentRecords.unshift(paymentRecord);

    // Phase 5: Auditable sales, COGS, and Cash/UPI ledger entries (recorded once on completion)
    this.appendLedgerEntry({
      storeId: so.storeId,
      sellerId: params.sellerId,
      entryType: 'online_sale',
      paymentMethod: params.paymentMethod,
      amountPaise: so.subtotalPaise,
      direction: 'credit',
      referenceType: 'seller_order',
      referenceId: so.id,
      occurredAtMs: nowMs,
    });
    this.appendLedgerEntry({
      storeId: so.storeId,
      sellerId: params.sellerId,
      entryType: params.paymentMethod === 'cash' ? 'cash_receipt' : 'upi_receipt',
      paymentMethod: params.paymentMethod,
      amountPaise: so.subtotalPaise,
      direction: 'credit',
      referenceType: 'seller_order',
      referenceId: so.id,
      occurredAtMs: nowMs,
    });
    if (hasKnownCost) {
      this.appendLedgerEntry({
        storeId: so.storeId,
        sellerId: params.sellerId,
        entryType: 'cogs',
        paymentMethod: 'non_cash',
        amountPaise: totalCogsPaise,
        direction: 'debit',
        referenceType: 'seller_order',
        referenceId: so.id,
        occurredAtMs: nowMs,
      });
    }

    // Phase 7: Eligible leaderboard events (skip self-purchases; 1 buyer_checkout per parentOrderId)
    if (so.customerId !== so.sellerId) {
      const buyerRef = `buyer:${so.parentOrderId}`;
      if (!this.state.leaderboardEvents.some((e) => e.referenceId === buyerRef)) {
        this.state.leaderboardEvents.push({
          id: `lb-${nowMs}-b-${so.parentOrderId}`,
          eventType: 'buyer_checkout',
          actorId: so.customerId,
          referenceId: buyerRef,
          unitsCount: 1,
          isExcluded: false,
          occurredAtMs: nowMs,
        });
      }
      this.state.leaderboardEvents.push({
        id: `lb-${nowMs}-s-${so.id}`,
        eventType: 'retail_sale',
        actorId: so.sellerId,
        referenceId: `retail:${so.id}`,
        unitsCount: 1,
        isExcluded: false,
        occurredAtMs: nowMs,
      });
      for (const item of so.items) {
        this.state.leaderboardEvents.push({
          id: `lb-${nowMs}-p-${so.id}-${item.productId}`,
          eventType: 'product_unit_sold',
          actorId: so.sellerId,
          productId: item.productId,
          referenceId: `prod:${so.id}:${item.productId}`,
          unitsCount: item.quantity,
          isExcluded: false,
          occurredAtMs: nowMs,
        });
      }
    }

    this.state.notifications.unshift({
      id: `notif-done-${so.id}`,
      userId: so.customerId,
      sellerOrderId: so.id,
      kind: 'order_completed',
      title: 'Pickup Completed',
      body: `Payment verified and pickup completed at ${so.storeName}.`,
      isRead: false,
      createdAtMs: nowMs,
    });

    this.state.auditLogs.unshift({
      id: `aud-done-${nowMs}-${so.id}`,
      actorId: params.sellerId,
      action: 'order_completed',
      targetTable: 'seller_orders',
      targetId: so.id,
      metadata: { amountPaise: so.subtotalPaise, paymentMethod: params.paymentMethod },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return { sellerOrder: so, paymentRecord };
  }

  // ==========================================================================
  // PHASE 4: SELLER PORTAL OPERATIONS (Strictly Owner-Scoped)
  // ==========================================================================

  private assertSuperAdmin(actorId: string): UserProfile {
    const admin = this.state.users[actorId];
    if (!admin || admin.role !== 'super_admin') {
      throw new Error('Unauthorized: Super Admin privileges required');
    }
    return admin;
  }

  private assertSellerActivated(sellerId: string) {
    const isActivated = this.state.sellerActivationRecords.some(
      (r) =>
        r.applicantId === sellerId &&
        (r.activationStatus === 'activated' || r.activationStatus === 'exempt')
    );
    if (!isActivated) {
      throw new Error('Seller activation (admin approval + ₹49 fee verification or exemption) is required');
    }
  }

  public upsertSellerProduct(params: {
    sellerId: string;
    storeId: Store['id'];
    productId?: string;
    name: string;
    description: string;
    brand?: string;
    sku?: string;
    category: string;
    packInfo: string;
    pricePaise: number;
    lowStockThreshold: number;
    isActive: boolean;
    imageSrc: string;
    cutoutMode?: 'dark' | 'light' | 'blue-pack';
  }): Product {
    const actor = this.state.users[params.sellerId];
    if (!actor || actor.isSuspended) {
      throw new Error('Suspended accounts cannot manage products');
    }
    const isAdmin = actor.role === 'super_admin';
    const store = isAdmin
      ? this.state.stores.find((s) => s.id === params.storeId)
      : this.assertStoreOwner(params.sellerId, params.storeId);
    if (!store) throw new Error('Store not found');

    if (!isAdmin) {
      this.assertSellerActivated(params.sellerId);
      if (store.approvalStatus !== 'approved') {
        throw new Error('Only approved stores can publish or edit products');
      }
    }

    const normalizedCat = params.category.trim().toLowerCase();
    if ((PROHIBITED_CATEGORIES as readonly string[]).includes(normalizedCat)) {
      throw new Error(`Prohibited product category: ${params.category}`);
    }
    const catRecord = this.state.categories.find((c) => c.id === normalizedCat);
    if (!catRecord || !catRecord.isEnabled) {
      throw new Error(`Category "${params.category}" is not enabled`);
    }
    if (!isAdmin && !store.assignedCategories.includes(normalizedCat)) {
      throw new Error(`Unauthorized category: ${store.name} is not assigned "${normalizedCat}"`);
    }
    if (!Number.isInteger(params.pricePaise) || params.pricePaise <= 0) {
      throw new Error('Selling price must be a positive integer in paise');
    }

    const nowMs = Date.now();

    if (params.productId) {
      const existing = this.state.products.find(
        (p) => p.id === params.productId && p.storeId === params.storeId
      );
      if (!existing) throw new Error('Product not found in your store');

      if (existing.pricePaise !== params.pricePaise) {
        this.state.productPriceHistory.unshift({
          id: `pph-${nowMs}-${existing.id}`,
          productId: existing.id,
          storeId: params.storeId,
          oldPricePaise: existing.pricePaise,
          newPricePaise: params.pricePaise,
          changedBy: params.sellerId,
          changedAtMs: nowMs,
        });
      }

      // Phase 7: Activated retail sellers independently edit products without admin approval
      existing.name = params.name.trim();
      existing.description = params.description.trim();
      existing.brand = params.brand?.trim() || existing.brand;
      existing.sku = params.sku?.trim() || existing.sku;
      existing.category = normalizedCat;
      existing.packInfo = params.packInfo.trim();
      existing.pricePaise = params.pricePaise;
      existing.lowStockThreshold = Math.max(0, params.lowStockThreshold);
      existing.isActive = params.isActive;
      existing.imageSrc = params.imageSrc || existing.imageSrc;
      if (params.cutoutMode) existing.cutoutMode = params.cutoutMode;

      this.state.auditLogs.unshift({
        id: `aud-prod-${nowMs}-${existing.id}`,
        actorId: params.sellerId,
        action: 'product_updated',
        targetTable: 'products',
        targetId: existing.id,
        metadata: { pricePaise: existing.pricePaise, isActive: existing.isActive },
        createdAtMs: nowMs,
      });

      this.saveToStorage();
      return existing;
    }

    // Phase 7: Activated retail sellers independently publish new products in assigned categories
    const created: Product = {
      id: `prod-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      storeId: params.storeId,
      name: params.name.trim(),
      description: params.description.trim(),
      brand: params.brand?.trim() || undefined,
      sku: params.sku?.trim() || undefined,
      category: normalizedCat,
      packInfo: params.packInfo.trim(),
      pricePaise: params.pricePaise,
      physicalStock: 0,
      reservedStock: 0,
      lowStockThreshold: Math.max(0, params.lowStockThreshold),
      approvalStatus: 'approved',
      isActive: params.isActive,
      isArchived: false,
      isTestInventory: false,
      imageSrc: params.imageSrc || '/assets/bourbon-100g.jpg',
      cutoutMode: params.cutoutMode ?? 'light',
    };

    this.state.products.push(created);
    this.state.auditLogs.unshift({
      id: `aud-prod-${nowMs}-${created.id}`,
      actorId: params.sellerId,
      action: 'product_created',
      targetTable: 'products',
      targetId: created.id,
      metadata: { name: created.name, pricePaise: created.pricePaise, category: created.category },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return created;
  }

  public restoreSellerProduct(sellerId: string, storeId: string, productId: string) {
    const actor = this.state.users[sellerId];
    if (actor?.role !== 'super_admin') {
      this.assertStoreOwner(sellerId, storeId);
    }
    const product = this.state.products.find(
      (p) => p.id === productId && p.storeId === storeId
    );
    if (!product) throw new Error('Product not found in store');
    product.isArchived = false;
    product.isActive = true;
    this.saveToStorage();
  }

  public requestCategoryExpansion(
    sellerId: string,
    storeId: string,
    categoryId: string,
    reason: string
  ) {
    const store = this.assertStoreOwner(sellerId, storeId);
    const nowMs = Date.now();
    this.state.approvalRequests.unshift({
      id: `apr-cat-${nowMs}`,
      category: 'category_expansion',
      applicantId: sellerId,
      targetId: `${storeId}:${categoryId}`,
      title: `Category Expansion: ${store.name} -> ${categoryId}`,
      summary: reason || `Requesting permission to sell in ${categoryId}`,
      status: 'pending',
      history: [{ status: 'pending', atMs: nowMs }],
      createdAtMs: nowMs,
    });
    this.saveToStorage();
  }

  public archiveSellerProduct(sellerId: string, storeId: Store['id'], productId: string) {
    this.assertStoreOwner(sellerId, storeId);
    const product = this.state.products.find(
      (p) => p.id === productId && p.storeId === storeId
    );
    if (!product) throw new Error('Product not found in your store');
    if (product.reservedStock > 0) {
      throw new Error('Cannot archive a product with active reserved stock');
    }
    product.isArchived = true;
    product.isActive = false;
    this.saveToStorage();
  }

  /** Supports individual units OR outer-pack × units-per-pack bulk conversion with landed cost allocation */
  public addStockBatch(params: {
    sellerId: string;
    storeId: Store['id'];
    productId: string;
    outerPacks?: number;
    unitsPerPack?: number;
    individualUnits?: number;
    damagedQty?: number;
    totalCostPaise: number;
    deliveryChargePaise?: number;
    voucherDiscountPaise?: number;
    otherExpensePaise?: number;
    sellingPricePaise?: number;
    updatePublishedSellingPrice?: boolean;
    fundingSource?: 'business_funds' | 'new_owner_capital';
    idempotencyKey?: string;
    paymentMethod?: PaymentMethod | 'non_cash';
    supplierName?: string;
    invoiceRef?: string;
    receiptUrl?: string;
    purchaseDate: string;
    batchNumber: string;
    expiryDate?: string;
    nowMs?: number;
  }): InventoryBatch {
    this.assertStoreOwner(params.sellerId, params.storeId);
    const product = this.state.products.find(
      (p) => p.id === params.productId && p.storeId === params.storeId
    );
    if (!product) throw new Error('Product not found in your store');

    if (params.idempotencyKey) {
      const dupAudit = this.state.auditLogs.find(
        (a) => a.action === 'purchase_recorded' && a.metadata?.idempotencyKey === params.idempotencyKey
      );
      if (dupAudit) {
        const existingBatch = this.state.inventoryBatches.find((b) => b.id === dupAudit.targetId);
        if (existingBatch) return existingBatch;
      }
    }

    const totalUnits =
      params.outerPacks && params.unitsPerPack
        ? params.outerPacks * params.unitsPerPack
        : (params.individualUnits ?? 0);

    if (!Number.isInteger(totalUnits) || totalUnits <= 0) {
      throw new Error('Purchased quantity must be a positive integer');
    }
    const damagedQty = params.damagedQty ?? 0;
    if (!Number.isInteger(damagedQty) || damagedQty < 0 || damagedQty > totalUnits) {
      throw new Error('Damaged quantity must be between 0 and purchased quantity');
    }
    const sellableUnits = totalUnits - damagedQty;

    if (!Number.isInteger(params.totalCostPaise) || params.totalCostPaise < 0) {
      throw new Error('Total cost must be non-negative integer paise');
    }

    const deliveryChargePaise = params.deliveryChargePaise ?? 0;
    const voucherDiscountPaise = params.voucherDiscountPaise ?? 0;
    const otherExpensePaise = params.otherExpensePaise ?? 0;
    const effectiveSellingPrice =
      params.sellingPricePaise && Number.isInteger(params.sellingPricePaise) && params.sellingPricePaise > 0
        ? params.sellingPricePaise
        : product.pricePaise;

    const alloc = allocatePurchaseCosts({
      lines: [
        {
          productId: product.id,
          units: totalUnits,
          baseCostPaise: params.totalCostPaise,
          sellingPricePaise: effectiveSellingPrice,
        },
      ],
      deliveryChargePaise,
      voucherDiscountPaise,
      otherExpensePaise,
    });

    const lineAlloc = alloc.lines[0];
    const nowMs = params.nowMs ?? Date.now();

    const batch: InventoryBatch = {
      id: `batch-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      productId: product.id,
      storeId: params.storeId,
      batchNumber: params.batchNumber.trim() || `B-${nowMs.toString().slice(-5)}`,
      supplierName: params.supplierName?.trim() || undefined,
      invoiceRef: params.invoiceRef?.trim() || undefined,
      receiptUrl: params.receiptUrl?.trim() || undefined,
      purchaseDate: params.purchaseDate,
      expiryDate: params.expiryDate || undefined,
      outerPacks: params.outerPacks,
      unitsPerPack: params.unitsPerPack,
      initialQty: totalUnits,
      remainingQty: sellableUnits,
      totalCostPaise: params.totalCostPaise,
      deliveryChargePaise,
      voucherDiscountPaise,
      otherExpensePaise,
      allocatedLandedCostPaise: lineAlloc.allocatedLandedCostPaise,
      unitCostPaise: lineAlloc.unitCostPaise,
      damagedQty,
      expiredQty: 0,
      isTestInventory: false,
      createdAtMs: nowMs,
    };

    product.physicalStock += sellableUnits;
    product.isTestInventory = false;
    this.state.inventoryBatches.unshift(batch);

    if (
      params.updatePublishedSellingPrice &&
      params.sellingPricePaise &&
      Number.isInteger(params.sellingPricePaise) &&
      params.sellingPricePaise > 0 &&
      params.sellingPricePaise !== product.pricePaise
    ) {
      this.state.productPriceHistory.unshift({
        id: `pph-${nowMs}-${product.id}`,
        productId: product.id,
        storeId: params.storeId,
        oldPricePaise: product.pricePaise,
        newPricePaise: params.sellingPricePaise,
        changedBy: params.sellerId,
        changedAtMs: nowMs,
      });
      product.pricePaise = params.sellingPricePaise;
    }

    if (alloc.netLandedCostPaise > 0) {
      const payMethod = params.paymentMethod ?? 'cash';
      if (params.fundingSource === 'new_owner_capital') {
        this.appendLedgerEntry({
          storeId: params.storeId,
          sellerId: params.sellerId,
          entryType: 'capital_contribution',
          paymentMethod: payMethod,
          amountPaise: alloc.netLandedCostPaise,
          direction: 'credit',
          referenceType: 'inventory_batch_capital',
          referenceId: batch.id,
          notes: `Owner capital funded purchase (${batch.batchNumber})`,
          occurredAtMs: nowMs,
        });
      }
      this.appendLedgerEntry({
        storeId: params.storeId,
        sellerId: params.sellerId,
        entryType: 'purchase',
        paymentMethod: payMethod,
        amountPaise: alloc.netLandedCostPaise,
        direction: 'debit',
        referenceType: 'inventory_batch',
        referenceId: batch.id,
        notes: params.invoiceRef ? `Invoice ${params.invoiceRef}` : batch.batchNumber,
        occurredAtMs: nowMs,
      });
    }

    if (sellableUnits > 0) {
      this.state.inventoryMovements.unshift({
        id: `mov-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        productId: product.id,
        storeId: params.storeId,
        movementType: 'restock',
        quantityDelta: sellableUnits,
        unitCostPaise: lineAlloc.unitCostPaise,
        referenceType: 'inventory_batch',
        referenceId: batch.id,
        actorId: params.sellerId,
        notes: params.outerPacks
          ? `${params.outerPacks} packs × ${params.unitsPerPack} units (${sellableUnits} sellable)`
          : `${sellableUnits} sellable units`,
        createdAtMs: nowMs,
      });
    }

    if (damagedQty > 0) {
      const damagedLossPaise = damagedQty * lineAlloc.unitCostPaise;
      this.state.inventoryMovements.unshift({
        id: `mov-dmg-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        productId: product.id,
        storeId: params.storeId,
        movementType: 'damage',
        quantityDelta: -damagedQty,
        unitCostPaise: lineAlloc.unitCostPaise,
        referenceType: 'inventory_batch',
        referenceId: batch.id,
        actorId: params.sellerId,
        notes: `Damaged on purchase (${damagedQty} units)`,
        createdAtMs: nowMs,
      });
      if (damagedLossPaise > 0) {
        this.appendLedgerEntry({
          storeId: params.storeId,
          sellerId: params.sellerId,
          entryType: 'inventory_loss',
          paymentMethod: 'non_cash',
          amountPaise: damagedLossPaise,
          direction: 'debit',
          referenceType: 'inventory_batch',
          referenceId: batch.id,
          notes: `Damaged on purchase (${damagedQty} units)`,
          occurredAtMs: nowMs,
        });
      }
    }

    if (params.idempotencyKey) {
      this.state.auditLogs.unshift({
        id: `aud-pur-${nowMs}-${batch.id}`,
        actorId: params.sellerId,
        action: 'purchase_recorded',
        targetTable: 'inventory_batches',
        targetId: batch.id,
        metadata: { idempotencyKey: params.idempotencyKey, sellableUnits, damagedQty },
        createdAtMs: nowMs,
      });
    }

    this.saveToStorage();
    return batch;
  }

  /** Multi-product purchase with fair proportional allocation of delivery, handling, and voucher discounts */
  public addMultiProductPurchase(params: {
    sellerId: string;
    storeId: Store['id'];
    items: {
      productId: string;
      outerPacks?: number;
      unitsPerPack?: number;
      individualUnits?: number;
      baseCostPaise: number;
      batchNumber: string;
      expiryDate?: string;
    }[];
    deliveryChargePaise: number;
    voucherDiscountPaise: number;
    otherExpensePaise: number;
    paymentMethod: PaymentMethod | 'non_cash';
    supplierName?: string;
    invoiceRef?: string;
    purchaseDate: string;
    nowMs?: number;
  }): { batches: InventoryBatch[]; netLandedCostPaise: number } {
    this.assertStoreOwner(params.sellerId, params.storeId);
    const nowMs = params.nowMs ?? Date.now();

    const allocInputs = params.items.map((item) => {
      const prod = this.state.products.find(
        (p) => p.id === item.productId && p.storeId === params.storeId
      );
      if (!prod) throw new Error(`Product ${item.productId} not found in your store`);
      const units =
        item.outerPacks && item.unitsPerPack
          ? item.outerPacks * item.unitsPerPack
          : (item.individualUnits ?? 0);
      if (!Number.isInteger(units) || units <= 0) {
        throw new Error('Units must be positive');
      }
      return {
        item,
        prod,
        units,
        baseCostPaise: item.baseCostPaise,
      };
    });

    const alloc = allocatePurchaseCosts({
      lines: allocInputs.map((a) => ({
        productId: a.prod.id,
        units: a.units,
        baseCostPaise: a.baseCostPaise,
        sellingPricePaise: a.prod.pricePaise,
      })),
      deliveryChargePaise: params.deliveryChargePaise,
      voucherDiscountPaise: params.voucherDiscountPaise,
      otherExpensePaise: params.otherExpensePaise,
    });

    const createdBatches: InventoryBatch[] = [];
    allocInputs.forEach((entry, idx) => {
      const lineAlloc = alloc.lines[idx];
      const batch: InventoryBatch = {
        id: `batch-${nowMs}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        productId: entry.prod.id,
        storeId: params.storeId,
        batchNumber: entry.item.batchNumber || `B-${nowMs.toString().slice(-4)}-${idx + 1}`,
        supplierName: params.supplierName,
        invoiceRef: params.invoiceRef,
        purchaseDate: params.purchaseDate,
        expiryDate: entry.item.expiryDate,
        outerPacks: entry.item.outerPacks,
        unitsPerPack: entry.item.unitsPerPack,
        initialQty: entry.units,
        remainingQty: entry.units,
        totalCostPaise: entry.baseCostPaise,
        deliveryChargePaise: 0,
        voucherDiscountPaise: 0,
        otherExpensePaise: 0,
        allocatedLandedCostPaise: lineAlloc.allocatedLandedCostPaise,
        unitCostPaise: lineAlloc.unitCostPaise,
        damagedQty: 0,
        expiredQty: 0,
        isTestInventory: false,
        createdAtMs: nowMs,
      };
      entry.prod.physicalStock += entry.units;
      entry.prod.isTestInventory = false;
      this.state.inventoryBatches.unshift(batch);
      createdBatches.push(batch);
    });

    if (alloc.netLandedCostPaise > 0) {
      this.appendLedgerEntry({
        storeId: params.storeId,
        sellerId: params.sellerId,
        entryType: 'purchase',
        paymentMethod: params.paymentMethod,
        amountPaise: alloc.netLandedCostPaise,
        direction: 'debit',
        referenceType: 'multi_purchase',
        referenceId: params.invoiceRef || `PO-${nowMs}`,
        occurredAtMs: nowMs,
      });
    }

    this.saveToStorage();
    return { batches: createdBatches, netLandedCostPaise: alloc.netLandedCostPaise };
  }

  /** Stock adjustment, damaged, expired, missing, or returned stock (never touches reserved stock) */
  public adjustStock(params: {
    sellerId: string;
    storeId: Store['id'];
    productId: string;
    adjustmentType: 'damage' | 'expired_writeoff' | 'missing' | 'return' | 'adjustment';
    quantityDelta: number;
    notes?: string;
    idempotencyKey?: string;
    nowMs?: number;
  }) {
    this.assertStoreOwner(params.sellerId, params.storeId);
    if (
      params.idempotencyKey &&
      this.state.auditLogs.some((a) => a.metadata?.idempotencyKey === params.idempotencyKey)
    ) {
      return;
    }
    const product = this.state.products.find(
      (p) => p.id === params.productId && p.storeId === params.storeId
    );
    if (!product) throw new Error('Product not found in your store');

    if (!Number.isInteger(params.quantityDelta) || params.quantityDelta === 0) {
      throw new Error('Quantity delta must be a non-zero integer');
    }

    const nextPhysical = product.physicalStock + params.quantityDelta;
    if (nextPhysical < 0) {
      throw new Error('Negative physical stock is not allowed');
    }
    if (nextPhysical < product.reservedStock) {
      throw new Error('Cannot reduce stock below active reserved quantity');
    }

    const nowMs = params.nowMs ?? Date.now();
    product.physicalStock = nextPhysical;

    let lossCostPaise: number | null = null;
    if (params.quantityDelta < 0) {
      const deduct = Math.abs(params.quantityDelta);
      lossCostPaise = this.consumeBatchesFEFO(
        product.id,
        deduct,
        params.adjustmentType === 'expired_writeoff'
      );
      if (
        lossCostPaise !== null &&
        lossCostPaise > 0 &&
        (params.adjustmentType === 'damage' ||
          params.adjustmentType === 'expired_writeoff' ||
          params.adjustmentType === 'missing')
      ) {
        this.appendLedgerEntry({
          storeId: params.storeId,
          sellerId: params.sellerId,
          entryType: 'inventory_loss',
          paymentMethod: 'non_cash',
          amountPaise: lossCostPaise,
          direction: 'debit',
          referenceType: params.adjustmentType,
          referenceId: product.id,
          notes: params.notes,
          occurredAtMs: nowMs,
        });
      }
    }

    this.state.inventoryMovements.unshift({
      id: `mov-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      productId: product.id,
      storeId: params.storeId,
      movementType: params.adjustmentType,
      quantityDelta: params.quantityDelta,
      referenceType: 'manual_adjustment',
      referenceId: product.id,
      actorId: params.sellerId,
      notes: params.notes,
      createdAtMs: nowMs,
    });

    this.state.auditLogs.unshift({
      id: `aud-adj-${nowMs}-${product.id}`,
      actorId: params.sellerId,
      action: params.adjustmentType,
      targetTable: 'products',
      targetId: product.id,
      metadata: {
        quantityDelta: params.quantityDelta,
        notes: params.notes,
        idempotencyKey: params.idempotencyKey,
      },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
  }

  /** Record offline sale (0% commission, protects reserved online stock) */
  public recordOfflineSale(params: {
    sellerId: string;
    storeId: Store['id'];
    productId: string;
    quantity: number;
    unitPricePaise: number;
    paymentMethod: PaymentMethod;
    isPaid: boolean;
    customerLabel?: string;
    notes?: string;
    nowMs?: number;
  }): OfflineSale {
    this.assertStoreOwner(params.sellerId, params.storeId);
    const product = this.state.products.find(
      (p) => p.id === params.productId && p.storeId === params.storeId
    );
    if (!product) throw new Error('Product not found in your store');

    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new Error('Quantity must be a positive integer');
    }
    if (!Number.isInteger(params.unitPricePaise) || params.unitPricePaise <= 0) {
      throw new Error('Unit price must be positive integer paise');
    }

    const available = getAvailableStock(product, this.state.inventoryBatches);
    if (available < params.quantity) {
      throw new Error(
        `Insufficient available stock (${available} available; ${product.reservedStock} reserved for online orders)`
      );
    }

    const nowMs = params.nowMs ?? Date.now();
    product.physicalStock -= params.quantity;
    const cogsPaise = this.consumeBatchesFEFO(product.id, params.quantity);

    const sale: OfflineSale = {
      id: `OFF-${this.state.offlineSales.length + 101}`,
      storeId: params.storeId,
      sellerId: params.sellerId,
      productId: product.id,
      productNameSnapshot: product.name,
      quantity: params.quantity,
      unitPricePaise: params.unitPricePaise,
      totalPaise: params.unitPricePaise * params.quantity,
      cogsPaise,
      paymentMethod: params.paymentMethod,
      isPaid: params.isPaid,
      customerLabel: params.customerLabel?.trim() || undefined,
      notes: params.notes?.trim() || undefined,
      soldAtMs: nowMs,
    };

    this.state.offlineSales.unshift(sale);
    this.appendLedgerEntry({
      storeId: params.storeId,
      sellerId: params.sellerId,
      entryType: 'offline_sale',
      paymentMethod: params.isPaid ? params.paymentMethod : 'non_cash',
      amountPaise: sale.totalPaise,
      direction: 'credit',
      referenceType: 'offline_sales',
      referenceId: sale.id,
      occurredAtMs: nowMs,
    });
    if (params.isPaid) {
      this.appendLedgerEntry({
        storeId: params.storeId,
        sellerId: params.sellerId,
        entryType: params.paymentMethod === 'cash' ? 'cash_receipt' : 'upi_receipt',
        paymentMethod: params.paymentMethod,
        amountPaise: sale.totalPaise,
        direction: 'credit',
        referenceType: 'offline_sales',
        referenceId: sale.id,
        occurredAtMs: nowMs,
      });
    }
    if (cogsPaise !== null) {
      this.appendLedgerEntry({
        storeId: params.storeId,
        sellerId: params.sellerId,
        entryType: 'cogs',
        paymentMethod: 'non_cash',
        amountPaise: cogsPaise,
        direction: 'debit',
        referenceType: 'offline_sales',
        referenceId: sale.id,
        occurredAtMs: nowMs,
      });
    }
    this.state.inventoryMovements.unshift({
      id: `mov-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      productId: product.id,
      storeId: params.storeId,
      movementType: 'offline_sale',
      quantityDelta: -params.quantity,
      referenceType: 'offline_sales',
      referenceId: sale.id,
      actorId: params.sellerId,
      notes: params.isPaid ? 'Paid offline' : 'Unpaid credit/tab',
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return sale;
  }

  public markOfflineSalePaid(sellerId: string, storeId: Store['id'], saleId: string) {
    this.assertStoreOwner(sellerId, storeId);
    const sale = this.state.offlineSales.find(
      (s) => s.id === saleId && s.storeId === storeId
    );
    if (!sale) throw new Error('Offline sale not found');
    sale.isPaid = true;
    this.saveToStorage();
  }

  public addSellerExpense(params: {
    sellerId: string;
    storeId: Store['id'];
    title: string;
    category: string;
    amountPaise: number;
    paymentMethod?: PaymentMethod;
    expenseDate: string;
    notes?: string;
    attachmentName?: string;
    nowMs?: number;
  }): SellerExpense {
    this.assertStoreOwner(params.sellerId, params.storeId);
    if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
      throw new Error('Expense amount must be positive integer paise');
    }
    const nowMs = params.nowMs ?? Date.now();
    const paymentMethod = params.paymentMethod ?? 'cash';
    const expense: SellerExpense = {
      id: `exp-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      storeId: params.storeId,
      sellerId: params.sellerId,
      title: params.title.trim(),
      category: params.category.trim() || 'operations',
      amountPaise: params.amountPaise,
      paymentMethod,
      expenseDate: params.expenseDate,
      notes: params.notes?.trim() || undefined,
      attachmentName: params.attachmentName?.trim() || undefined,
      createdAtMs: nowMs,
    };
    this.state.sellerExpenses.unshift(expense);
    this.appendLedgerEntry({
      storeId: params.storeId,
      sellerId: params.sellerId,
      entryType: 'operating_expense',
      paymentMethod,
      amountPaise: expense.amountPaise,
      direction: 'debit',
      referenceType: 'seller_expenses',
      referenceId: expense.id,
      notes: expense.title,
      occurredAtMs: nowMs,
    });
    this.saveToStorage();
    return expense;
  }

  // ==========================================================================
  // PHASE 5: CAPITAL, WITHDRAWALS, APPU RECEIVABLES, REFUNDS & BI
  // ==========================================================================

  public recordCapitalOrWithdrawal(params: {
    sellerId: string;
    storeId: Store['id'];
    kind: 'capital_contribution' | 'owner_withdrawal' | 'balance_adjustment';
    paymentMethod: PaymentMethod;
    amountPaise: number;
    direction?: 'credit' | 'debit';
    notes?: string;
    nowMs?: number;
  }): FinancialLedgerEntry {
    this.assertStoreOwner(params.sellerId, params.storeId);
    if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
      throw new Error('Amount must be positive integer paise');
    }
    const nowMs = params.nowMs ?? Date.now();
    const direction =
      params.kind === 'capital_contribution'
        ? 'credit'
        : params.kind === 'owner_withdrawal'
          ? 'debit'
          : (params.direction ?? 'credit');

    const entry = this.appendLedgerEntry({
      storeId: params.storeId,
      sellerId: params.sellerId,
      entryType: params.kind,
      paymentMethod: params.paymentMethod,
      amountPaise: params.amountPaise,
      direction,
      referenceType: 'manual_ledger',
      referenceId: `${params.kind}-${nowMs}`,
      notes: params.notes,
      occurredAtMs: nowMs,
    });
    this.saveToStorage();
    return entry;
  }

  public addOfflineReceivable(params: {
    sellerId: string;
    storeId: Store['id'];
    customerIdentifier: string;
    originalDate: string;
    originalAmountPaise: number;
    notes?: string;
    nowMs?: number;
  }): OfflineReceivable {
    this.assertStoreOwner(params.sellerId, params.storeId);
    if (!Number.isInteger(params.originalAmountPaise) || params.originalAmountPaise <= 0) {
      throw new Error('Original receivable amount must be positive integer paise');
    }
    const nowMs = params.nowMs ?? Date.now();
    const rec: OfflineReceivable = {
      id: `appu-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      storeId: params.storeId,
      sellerId: params.sellerId,
      customerIdentifier: params.customerIdentifier.trim(),
      originalDate: params.originalDate,
      originalAmountPaise: params.originalAmountPaise,
      amountReceivedPaise: 0,
      notes: params.notes?.trim() || undefined,
      createdAtMs: nowMs,
    };
    this.state.offlineReceivables.unshift(rec);
    this.saveToStorage();
    return rec;
  }

  /** Repayment reduces outstanding balance and credits Cash/UPI without double-counting sale revenue */
  public recordReceivableRepayment(params: {
    sellerId: string;
    storeId: Store['id'];
    receivableId: string;
    amountPaise: number;
    paymentMethod: PaymentMethod;
    notes?: string;
    nowMs?: number;
  }): OfflineReceivable {
    this.assertStoreOwner(params.sellerId, params.storeId);
    const rec = this.state.offlineReceivables.find(
      (r) => r.id === params.receivableId && r.storeId === params.storeId
    );
    if (!rec) throw new Error('Receivable not found in your store');

    const outstanding = rec.originalAmountPaise - rec.amountReceivedPaise;
    if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
      throw new Error('Repayment amount must be positive');
    }
    if (params.amountPaise > outstanding) {
      throw new Error('Repayment cannot exceed outstanding balance');
    }

    const nowMs = params.nowMs ?? Date.now();
    rec.amountReceivedPaise += params.amountPaise;
    if (rec.amountReceivedPaise === rec.originalAmountPaise) {
      rec.settlementDate = new Date(nowMs).toISOString().slice(0, 10);
    }

    this.state.receivableRepayments.unshift({
      id: `rep-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      receivableId: rec.id,
      storeId: params.storeId,
      sellerId: params.sellerId,
      amountPaise: params.amountPaise,
      paymentMethod: params.paymentMethod,
      repaidAtMs: nowMs,
      notes: params.notes,
    });

    this.appendLedgerEntry({
      storeId: params.storeId,
      sellerId: params.sellerId,
      entryType: 'receivable_collection',
      paymentMethod: params.paymentMethod,
      amountPaise: params.amountPaise,
      direction: 'credit',
      referenceType: 'offline_receivables',
      referenceId: rec.id,
      notes: `Appu repayment (${rec.customerIdentifier})`,
      occurredAtMs: nowMs,
    });

    this.saveToStorage();
    return rec;
  }

  /** Refund/Return: reverses revenue & COGS without duplicate records */
  public recordSaleRefund(params: {
    sellerId: string;
    storeId: Store['id'];
    sellerOrderId: string;
    paymentMethod: PaymentMethod;
    reason: string;
    restockReturned: boolean;
    nowMs?: number;
  }): SaleRefund {
    this.assertStoreOwner(params.sellerId, params.storeId);
    const so = this.state.sellerOrders.find(
      (o) => o.id === params.sellerOrderId && o.storeId === params.storeId
    );
    if (!so || so.status !== 'completed') {
      throw new Error('Only completed orders can be refunded');
    }
    if (this.state.saleRefunds.some((r) => r.sellerOrderId === so.id)) {
      throw new Error('Refund already recorded for this order');
    }

    const pay = this.state.paymentRecords.find((p) => p.sellerOrderId === so.id);
    const cogsReversedPaise = pay?.cogsPaise ?? 0;
    const nowMs = params.nowMs ?? Date.now();

    const refund: SaleRefund = {
      id: `ref-${nowMs}-${so.id}`,
      storeId: params.storeId,
      sellerId: params.sellerId,
      sellerOrderId: so.id,
      refundAmountPaise: so.subtotalPaise,
      cogsReversedPaise,
      paymentMethod: params.paymentMethod,
      reason: params.reason.trim(),
      restockReturned: params.restockReturned,
      createdAtMs: nowMs,
    };
    this.state.saleRefunds.unshift(refund);

    this.appendLedgerEntry({
      storeId: params.storeId,
      sellerId: params.sellerId,
      entryType: 'refund',
      paymentMethod: params.paymentMethod,
      amountPaise: so.subtotalPaise,
      direction: 'debit',
      referenceType: 'sale_refunds',
      referenceId: refund.id,
      notes: params.reason,
      occurredAtMs: nowMs,
    });

    if (cogsReversedPaise > 0) {
      this.appendLedgerEntry({
        storeId: params.storeId,
        sellerId: params.sellerId,
        entryType: 'return_reversal',
        paymentMethod: 'non_cash',
        amountPaise: cogsReversedPaise,
        direction: 'credit',
        referenceType: 'sale_refunds',
        referenceId: refund.id,
        occurredAtMs: nowMs,
      });
    }

    if (params.restockReturned) {
      for (const item of so.items) {
        const prod = this.state.products.find((p) => p.id === item.productId);
        if (prod) {
          prod.physicalStock += item.quantity;
          this.state.inventoryMovements.unshift({
            id: `mov-ret-${nowMs}-${prod.id}`,
            productId: prod.id,
            storeId: params.storeId,
            movementType: 'return',
            quantityDelta: item.quantity,
            referenceType: 'sale_refunds',
            referenceId: refund.id,
            actorId: params.sellerId,
            notes: params.reason,
            createdAtMs: nowMs,
          });
        }
      }
    }

    // Exclude leaderboard events tied to this refunded order
    for (const ev of this.state.leaderboardEvents) {
      if (
        ev.referenceId === `retail:${so.id}` ||
        ev.referenceId.startsWith(`prod:${so.id}:`) ||
        ev.referenceId === `buyer:${so.parentOrderId}`
      ) {
        ev.isExcluded = true;
      }
    }

    this.saveToStorage();
    return refund;
  }

  public getAccountingSummary(params: {
    sellerId: string;
    storeId: Store['id'];
    preset: DateFilterPreset;
    customStart?: string;
    customEnd?: string;
    nowMs?: number;
  }) {
    const store = this.assertStoreOwner(params.sellerId, params.storeId);
    const { startMs, endMs } = getDateRangeBounds({
      preset: params.preset,
      timezone: store.businessTimezone,
      customStart: params.customStart,
      customEnd: params.customEnd,
      nowMs: params.nowMs,
    });
    return {
      startMs,
      endMs,
      summary: computeAccountingSummary({
        store,
        products: this.state.products,
        batches: this.state.inventoryBatches,
        ledger: this.state.financialLedger,
        receivables: this.state.offlineReceivables,
        sellerOrders: this.state.sellerOrders,
        refunds: this.state.saleRefunds,
        startMs,
        endMs,
      }),
    };
  }

  public getBusinessIntelligence(sellerId: string, storeId: Store['id'], nowMs = Date.now()) {
    const store = this.assertStoreOwner(sellerId, storeId);
    return computeBusinessIntelligence({
      store,
      products: this.state.products,
      batches: this.state.inventoryBatches,
      sellerOrders: this.state.sellerOrders,
      paymentRecords: this.state.paymentRecords,
      offlineSales: this.state.offlineSales,
      expenses: this.state.sellerExpenses,
      nowMs,
    });
  }

  public updateStoreSettings(params: {
    sellerId: string;
    storeId: Store['id'];
    isOpen?: boolean;
    vacationMode?: boolean;
    reopeningDate?: string;
    operatingHours?: string;
    description?: string;
    roomNumber?: string;
    lowStockDefaultThreshold?: number;
    notifyNewOrder?: boolean;
    notifyLowStock?: boolean;
    businessTimezone?: string;
    openingCashPaise?: number;
    openingUpiPaise?: number;
  }): Store {
    const store = this.assertStoreOwner(params.sellerId, params.storeId);
    if (params.isOpen !== undefined) store.isOpen = params.isOpen;
    if (params.vacationMode !== undefined) store.vacationMode = params.vacationMode;
    if (params.reopeningDate !== undefined) store.reopeningDate = params.reopeningDate || undefined;
    if (params.operatingHours !== undefined) store.operatingHours = params.operatingHours;
    if (params.description !== undefined) store.description = params.description;
    if (params.roomNumber !== undefined) store.roomNumber = params.roomNumber;
    if (params.lowStockDefaultThreshold !== undefined) {
      store.lowStockDefaultThreshold = Math.max(0, params.lowStockDefaultThreshold);
    }
    if (params.notifyNewOrder !== undefined) store.notifyNewOrder = params.notifyNewOrder;
    if (params.notifyLowStock !== undefined) store.notifyLowStock = params.notifyLowStock;
    if (params.businessTimezone !== undefined) store.businessTimezone = params.businessTimezone;
    if (params.openingCashPaise !== undefined) store.openingCashPaise = params.openingCashPaise;
    if (params.openingUpiPaise !== undefined) store.openingUpiPaise = params.openingUpiPaise;

    this.state.auditLogs.unshift({
      id: `aud-store-${Date.now()}-${store.id}`,
      actorId: params.sellerId,
      action: 'store_settings_updated',
      targetTable: 'stores',
      targetId: store.id,
      metadata: { isOpen: store.isOpen, vacationMode: store.vacationMode },
      createdAtMs: Date.now(),
    });

    this.saveToStorage();
    return store;
  }

  /** Seller Registration & Approval Workflow */
  public submitSellerApplication(params: {
    applicantId: string;
    storeName: string;
    sellerModel: 'founder' | 'business_seller';
    pickupRoom: string;
    description: string;
    agreedPricingTerms: boolean;
    submitForApproval: boolean;
  }): SellerApplication {
    const app: SellerApplication = {
      id: `app-${Date.now()}`,
      applicantId: params.applicantId,
      storeName: params.storeName.trim(),
      sellerModel: params.sellerModel,
      pickupRoom: params.pickupRoom.trim(),
      description: params.description.trim(),
      status: params.submitForApproval ? 'pending' : 'draft',
      agreedPricingTerms: params.agreedPricingTerms,
      createdAtMs: Date.now(),
    };
    this.state.sellerApplications.unshift(app);
    this.saveToStorage();
    return app;
  }

  public reviewSellerApplication(params: {
    adminId: string;
    applicationId: string;
    decision: Extract<ApprovalState, 'approved' | 'rejected' | 'changes_requested' | 'suspended'>;
    reason?: string;
  }): SellerApplication {
    this.assertSuperAdmin(params.adminId);
    const app = this.state.sellerApplications.find((a) => a.id === params.applicationId);
    if (!app) throw new Error('Application not found');
    if (app.applicantId === params.adminId) {
      throw new Error('Self-approval is prohibited');
    }

    const nowMs = Date.now();
    app.status = params.decision;
    app.reviewedBy = params.adminId;
    app.reviewedAtMs = nowMs;

    const store = this.state.stores.find((s) => s.ownerId === app.applicantId);
    if (store) {
      store.approvalStatus = params.decision;
    }

    const actRec = this.state.sellerActivationRecords.find(
      (r) => r.applicantId === app.applicantId
    );
    if (actRec) {
      actRec.applicationStatus = params.decision;
      if (params.decision === 'approved') {
        if (actRec.sellerType === 'founder' || actRec.isExempt) {
          actRec.activationStatus = 'exempt';
          actRec.activatedAtMs = nowMs;
        } else if (actRec.sellerType === 'casual_seller') {
          // One-Time Seller registration is FREE (₹0 upfront); activates immediately on approval
          actRec.activationFeePaise = 0;
          actRec.activationStatus = 'activated';
          actRec.activatedAtMs = nowMs;
          const applicant = this.state.users[app.applicantId];
          if (applicant) applicant.role = 'casual_seller';
        } else if (
          actRec.activationStatus !== 'activated' &&
          actRec.activationStatus !== 'verified'
        ) {
          actRec.activationStatus = 'pending_payment';
        }
      } else if (params.decision === 'rejected') {
        actRec.activationStatus = 'rejected';
      }
    }

    const apr = this.state.approvalRequests.find((r) => r.targetId === app.id);
    if (apr) {
      apr.status = params.decision;
      apr.decisionReason = params.reason;
      apr.decidedBy = params.adminId;
      apr.decidedAtMs = nowMs;
      apr.history.push({ status: params.decision, reason: params.reason, by: params.adminId, atMs: nowMs });
    }

    this.state.auditLogs.unshift({
      id: `aud-app-${nowMs}-${app.id}`,
      actorId: params.adminId,
      action: `seller_application_${params.decision}`,
      targetTable: 'seller_applications',
      targetId: app.id,
      metadata: { reason: params.reason },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return app;
  }

  // ==========================================================================
  // MASTER UPDATE: CUSTOMER REGISTRATION, ₹49 ACTIVATION, REVISIONS,
  // CASUAL RESALE & CENTRALIZED SUPER ADMIN GOVERNANCE
  // ==========================================================================

  public submitCustomerRegistration(params: {
    userId: string;
    displayName: string;
    campusEmail: string;
    hostelBlock: string;
  }): CustomerRegistration {
    const nowMs = Date.now();
    const user = this.state.users[params.userId] ?? {
      id: params.userId,
      displayName: params.displayName.trim(),
      campusEmail: params.campusEmail.trim(),
      hostelBlock: params.hostelBlock.trim(),
      role: 'student_buyer',
      studentVerified: false,
      registrationStatus: 'pending_approval',
    };
    user.displayName = params.displayName.trim();
    user.campusEmail = params.campusEmail.trim();
    user.hostelBlock = params.hostelBlock.trim();
    user.registrationStatus = 'pending_approval';
    this.state.users[params.userId] = user;

    const reg: CustomerRegistration = {
      id: `creg-${nowMs}`,
      userId: params.userId,
      displayName: user.displayName,
      campusEmail: user.campusEmail,
      hostelBlock: user.hostelBlock,
      status: 'pending',
      createdAtMs: nowMs,
    };
    this.state.customerRegistrations.unshift(reg);
    this.state.approvalRequests.unshift({
      id: `apr-${reg.id}`,
      category: 'customer_registration',
      applicantId: params.userId,
      targetId: reg.id,
      title: `Customer Registration: ${user.displayName}`,
      summary: `${user.campusEmail} • ${user.hostelBlock}`,
      status: 'pending',
      history: [{ status: 'pending', atMs: nowMs }],
      createdAtMs: nowMs,
    });
    this.saveToStorage();
    return reg;
  }

  public reviewCustomerRegistration(params: {
    adminId: string;
    registrationId: string;
    decision: 'approved' | 'rejected' | 'changes_requested';
    reason?: string;
  }): CustomerRegistration {
    this.assertSuperAdmin(params.adminId);
    const reg = this.state.customerRegistrations.find((r) => r.id === params.registrationId);
    if (!reg) throw new Error('Registration not found');
    if (reg.userId === params.adminId) throw new Error('Self-approval is prohibited');

    const nowMs = Date.now();
    reg.status = params.decision;
    reg.decisionReason = params.reason;
    reg.reviewedBy = params.adminId;
    reg.reviewedAtMs = nowMs;

    const user = this.state.users[reg.userId];
    if (user) {
      user.registrationStatus = params.decision;
      user.studentVerified = params.decision === 'approved';
      user.rejectionReason = params.decision === 'rejected' ? params.reason : undefined;
    }

    const apr = this.state.approvalRequests.find((r) => r.targetId === reg.id);
    if (apr) {
      apr.status = params.decision;
      apr.decisionReason = params.reason;
      apr.decidedBy = params.adminId;
      apr.decidedAtMs = nowMs;
      apr.history.push({ status: params.decision, reason: params.reason, by: params.adminId, atMs: nowMs });
    }

    this.state.notifications.unshift({
      id: `notif-creg-${nowMs}-${reg.userId}`,
      userId: reg.userId,
      sellerOrderId: null,
      kind: 'approval_decision',
      title: `Registration ${params.decision === 'approved' ? 'Approved' : params.decision}`,
      body: params.reason || 'Your student registration status has been updated by Super Admin.',
      isRead: false,
      createdAtMs: nowMs,
    });
    this.state.auditLogs.unshift({
      id: `aud-creg-${nowMs}-${reg.id}`,
      actorId: params.adminId,
      action: `customer_registration_${params.decision}`,
      targetTable: 'customer_registrations',
      targetId: reg.id,
      metadata: { reason: params.reason },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return reg;
  }

  /** Step 1-4 of Seller Activation: Approved customer applies as Business, Casual, or Founder */
  public applyForSeller(params: {
    applicantId: string;
    sellerType: 'business_seller' | 'casual_seller' | 'founder';
    storeName: string;
    pickupRoom: string;
    description: string;
    agreedPricingTerms: boolean;
  }): { application: SellerApplication; activationRecord: SellerActivationRecord } {
    const user = this.state.users[params.applicantId];
    if (!user || user.registrationStatus !== 'approved') {
      throw new Error('Only admin-approved customers can apply to become a seller');
    }

    const nowMs = Date.now();
    const existingAct = this.state.sellerActivationRecords.find(
      (r) => r.applicantId === params.applicantId
    );

    // Retail reactivation does NOT recharge ₹49; upgrading One-Time -> Retail DOES require ₹49 retail activation
    const alreadyPaidRetailOrExempt =
      existingAct &&
      ((existingAct.sellerType === 'business_seller' &&
        (existingAct.activationStatus === 'activated' ||
          existingAct.activationStatus === 'verified')) ||
        existingAct.isExempt);

    const application: SellerApplication = {
      id: `app-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
      applicantId: params.applicantId,
      storeName: params.storeName.trim(),
      sellerModel: params.sellerType,
      pickupRoom: params.pickupRoom.trim(),
      description: params.description.trim(),
      status: 'pending',
      agreedPricingTerms: params.agreedPricingTerms,
      createdAtMs: nowMs,
    };
    this.state.sellerApplications.unshift(application);

    let activationRecord: SellerActivationRecord;
    if (alreadyPaidRetailOrExempt && existingAct) {
      existingAct.sellerType = params.sellerType;
      existingAct.applicationStatus = 'pending';
      activationRecord = existingAct;
    } else {
      const isFounder = params.sellerType === 'founder';
      const isOneTime = params.sellerType === 'casual_seller';
      activationRecord = {
        id: `act-${nowMs}-${params.applicantId}`,
        applicantId: params.applicantId,
        sellerType: params.sellerType,
        applicationStatus: 'pending',
        activationFeePaise: isFounder || isOneTime ? 0 : 4900,
        isExempt: isFounder,
        exemptionReason: isFounder ? 'Founder account exempt from ₹49 activation fee' : undefined,
        activationStatus: 'pending_approval',
        refundStatus: 'none',
        createdAtMs: nowMs,
      };
      // Replace prior non-retail activation record cleanly while preserving resale/fee history
      this.state.sellerActivationRecords = [
        activationRecord,
        ...this.state.sellerActivationRecords.filter((r) => r.applicantId !== params.applicantId),
      ];
    }

    const category: ApprovalCategory =
      params.sellerType === 'casual_seller'
        ? 'casual_seller_application'
        : 'business_seller_application';

    this.state.approvalRequests.unshift({
      id: `apr-${application.id}`,
      category,
      applicantId: params.applicantId,
      targetId: application.id,
      title: `${params.sellerType === 'casual_seller' ? 'One-Time' : params.sellerType === 'founder' ? 'Founder' : 'Retail'} Seller Application: ${application.storeName}`,
      summary: `${application.pickupRoom} • ${
        params.sellerType === 'casual_seller'
          ? 'Free registration (₹19 only on sales >= ₹500)'
          : alreadyPaidRetailOrExempt
            ? 'No duplicate ₹49 fee'
            : '₹49 one-time retail activation fee'
      }`,
      status: 'pending',
      history: [{ status: 'pending', atMs: nowMs }],
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return { application, activationRecord };
  }

  /** Step 8: Approved applicant submits simulated ₹49 payment (rejected applicants cannot pay) */
  public submitActivationPayment(params: {
    applicantId: string;
    paymentMethod: PaymentMethod;
    transactionReference?: string;
  }): SellerActivationRecord {
    const rec = this.state.sellerActivationRecords.find(
      (r) => r.applicantId === params.applicantId
    );
    if (!rec) throw new Error('Seller application record not found');
    if (rec.applicationStatus === 'rejected') {
      throw new Error('Rejected applicants cannot be charged');
    }
    if (rec.applicationStatus !== 'approved') {
      throw new Error('Admin application approval is required before ₹49 payment');
    }
    if (
      rec.activationStatus === 'activated' ||
      rec.activationStatus === 'verified' ||
      rec.activationStatus === 'pending_verification' ||
      rec.activationStatus === 'exempt'
    ) {
      throw new Error('Duplicate ₹49 activation charge prevented');
    }

    const nowMs = Date.now();
    rec.paymentMethod = params.paymentMethod;
    rec.transactionReference = params.transactionReference?.trim() || undefined;
    rec.paidAtMs = nowMs;
    rec.activationStatus = 'pending_verification';

    this.state.approvalRequests.unshift({
      id: `apr-fee-${nowMs}-${rec.id}`,
      category: 'activation_fee_verification',
      applicantId: params.applicantId,
      targetId: rec.id,
      title: `Verify ₹49 Activation Fee (${rec.sellerType})`,
      summary: `${params.paymentMethod} • Ref: ${rec.transactionReference || 'N/A'}`,
      status: 'pending',
      history: [{ status: 'pending', atMs: nowMs }],
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return rec;
  }

  /** Step 9-11: Super Admin verifies ₹49 payment and activates seller permissions */
  public verifyActivationPayment(params: {
    adminId: string;
    activationRecordId: string;
  }): SellerActivationRecord {
    this.assertSuperAdmin(params.adminId);
    const rec = this.state.sellerActivationRecords.find(
      (r) => r.id === params.activationRecordId
    );
    if (!rec) throw new Error('Activation record not found');
    if (rec.applicantId === params.adminId) throw new Error('Self-approval is prohibited');
    if (rec.applicationStatus !== 'approved') {
      throw new Error('Seller application must be approved first');
    }
    if (rec.activationStatus === 'activated') {
      throw new Error('Seller is already activated');
    }

    const nowMs = Date.now();
    const receiptRef = `AK-RCPT-${nowMs.toString().slice(-6)}`;
    rec.activationStatus = 'activated';
    rec.verifiedAtMs = nowMs;
    rec.verifyingAdminId = params.adminId;
    rec.receiptReference = receiptRef;
    rec.activatedAtMs = nowMs;

    const user = this.state.users[rec.applicantId];
    if (user && rec.sellerType !== 'founder') {
      user.role = rec.sellerType;
    }

    this.state.platformActivationLedger.unshift({
      id: `pact-${nowMs}-${rec.id}`,
      activationRecordId: rec.id,
      applicantId: rec.applicantId,
      entryKind: 'activation_receipt',
      amountPaise: rec.activationFeePaise,
      paymentMethod: rec.paymentMethod ?? 'upi_pickup',
      receiptReference: receiptRef,
      verifiedBy: params.adminId,
      notes: 'One-time ₹49 seller registration & management fee',
      createdAtMs: nowMs,
    });

    const apr = this.state.approvalRequests.find((r) => r.targetId === rec.id);
    if (apr) {
      apr.status = 'approved';
      apr.decidedBy = params.adminId;
      apr.decidedAtMs = nowMs;
      apr.history.push({ status: 'approved', by: params.adminId, atMs: nowMs });
    }

    this.state.notifications.unshift({
      id: `notif-act-${nowMs}-${rec.applicantId}`,
      userId: rec.applicantId,
      sellerOrderId: null,
      kind: 'activation_verified',
      title: 'Seller Account Activated',
      body: `Your ₹49 activation payment is verified. Receipt: ${receiptRef}`,
      isRead: false,
      createdAtMs: nowMs,
    });
    this.state.auditLogs.unshift({
      id: `aud-act-${nowMs}-${rec.id}`,
      actorId: params.adminId,
      action: 'seller_activation_verified',
      targetTable: 'seller_activation_records',
      targetId: rec.id,
      metadata: { amountPaise: rec.activationFeePaise, receiptRef },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return rec;
  }

  public grantActivationFeeExemption(params: {
    adminId: string;
    activationRecordId: string;
    reason: string;
  }): SellerActivationRecord {
    this.assertSuperAdmin(params.adminId);
    const rec = this.state.sellerActivationRecords.find(
      (r) => r.id === params.activationRecordId
    );
    if (!rec) throw new Error('Activation record not found');

    const nowMs = Date.now();
    rec.isExempt = true;
    rec.activationFeePaise = 0;
    rec.exemptionReason = params.reason.trim();
    rec.activationStatus = 'exempt';
    rec.verifiedAtMs = nowMs;
    rec.verifyingAdminId = params.adminId;
    rec.activatedAtMs = nowMs;

    const user = this.state.users[rec.applicantId];
    if (user && rec.sellerType !== 'founder') {
      user.role = rec.sellerType;
    }

    this.state.platformActivationLedger.unshift({
      id: `pact-ex-${nowMs}-${rec.id}`,
      activationRecordId: rec.id,
      applicantId: rec.applicantId,
      entryKind: 'exemption',
      amountPaise: 0,
      paymentMethod: 'exempt',
      verifiedBy: params.adminId,
      notes: rec.exemptionReason,
      createdAtMs: nowMs,
    });
    this.state.auditLogs.unshift({
      id: `aud-ex-${nowMs}-${rec.id}`,
      actorId: params.adminId,
      action: 'activation_fee_exempted',
      targetTable: 'seller_activation_records',
      targetId: rec.id,
      metadata: { reason: rec.exemptionReason },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return rec;
  }

  /** Super Admin approval of new products and pending product revisions */
  public reviewProductOrRevision(params: {
    adminId: string;
    targetType: 'product' | 'revision';
    targetId: string;
    decision: 'approved' | 'rejected' | 'changes_requested';
    reason?: string;
  }) {
    this.assertSuperAdmin(params.adminId);
    const nowMs = Date.now();

    if (params.targetType === 'product') {
      const prod = this.state.products.find((p) => p.id === params.targetId);
      if (!prod) throw new Error('Product not found');
      prod.approvalStatus = params.decision;
      const apr = this.state.approvalRequests.find((r) => r.targetId === prod.id);
      if (apr) {
        apr.status = params.decision;
        apr.decisionReason = params.reason;
        apr.decidedBy = params.adminId;
        apr.decidedAtMs = nowMs;
        apr.history.push({ status: params.decision, reason: params.reason, by: params.adminId, atMs: nowMs });
      }
      this.saveToStorage();
      return;
    }

    const rev = this.state.productRevisions.find((r) => r.id === params.targetId);
    if (!rev) throw new Error('Product revision not found');
    rev.status = params.decision;
    rev.decisionReason = params.reason;
    rev.reviewedBy = params.adminId;
    rev.reviewedAtMs = nowMs;

    if (params.decision === 'approved') {
      const prod = this.state.products.find((p) => p.id === rev.productId);
      if (prod) {
        prod.name = rev.proposedName;
        prod.description = rev.proposedDescription;
        prod.pricePaise = rev.proposedPricePaise;
        prod.imageSrc = rev.proposedImageSrc;
      }
    }

    const apr = this.state.approvalRequests.find((r) => r.targetId === rev.id);
    if (apr) {
      apr.status = params.decision;
      apr.decisionReason = params.reason;
      apr.decidedBy = params.adminId;
      apr.decidedAtMs = nowMs;
      apr.history.push({ status: params.decision, reason: params.reason, by: params.adminId, atMs: nowMs });
    }

    this.state.notifications.unshift({
      id: `notif-rev-${nowMs}-${rev.sellerId}`,
      userId: rev.sellerId,
      sellerOrderId: null,
      kind: 'approval_decision',
      title: `Product Revision ${params.decision}`,
      body: params.reason || `Your revision for ${rev.proposedName} was ${params.decision}.`,
      isRead: false,
      createdAtMs: nowMs,
    });

    this.saveToStorage();
  }

  // ==========================================================================
  // ONE-TIME SELLER MARKETPLACE (1 active listing, ₹0 < ₹500, ₹19 >= ₹500)
  // ==========================================================================

  public createCasualListing(params: {
    sellerId: string;
    title: string;
    description: string;
    category?: string;
    condition: CasualResaleListing['condition'];
    defectDisclosure: string;
    missingAccessories?: string;
    pricingMode: 'fixed' | 'negotiable';
    pricePaise: number;
    pickupZone: string;
    imageSrc?: string;
  }): CasualResaleListing {
    const user = this.state.users[params.sellerId];
    if (!user || user.registrationStatus !== 'approved' || user.isSuspended) {
      throw new Error('Active authenticated customer account required to post a one-time listing');
    }
    if (!Number.isInteger(params.pricePaise) || params.pricePaise <= 0) {
      throw new Error('Listing price must be positive integer paise');
    }

    // Count pending, approved, published, and reserved listings toward the 1-listing limit
    const activeCount = this.state.casualResaleListings.filter(
      (l) =>
        l.sellerId === params.sellerId &&
        (l.listingStatus === 'active' || l.listingStatus === 'reserved') &&
        l.approvalStatus !== 'rejected' &&
        l.approvalStatus !== 'revoked'
    ).length;
    if (activeCount >= 1) {
      throw new Error('One-time sellers can have at most 1 active listing at a time');
    }

    const nowMs = Date.now();
    const listing: CasualResaleListing = {
      id: `resale-${nowMs}`,
      sellerId: params.sellerId,
      sellerName: user.displayName,
      title: params.title.trim(),
      description: params.description.trim(),
      category: params.category?.trim().toLowerCase() || 'electronics',
      condition: params.condition,
      defectDisclosure: params.defectDisclosure.trim() || 'None',
      missingAccessories: params.missingAccessories?.trim() || 'None',
      pricingMode: params.pricingMode,
      pricePaise: params.pricePaise,
      imageSrc: params.imageSrc || '',
      pickupZone: params.pickupZone.trim(),
      approvalStatus: 'approved',
      listingStatus: 'active',
      createdAtMs: nowMs,
    };
    this.state.casualResaleListings.unshift(listing);
    this.saveToStorage();
    return listing;
  }

  public removeCasualListing(actorId: string, listingId: string): CasualResaleListing {
    const actor = this.state.users[actorId];
    if (!actor || actor.isSuspended) {
      throw new Error('Suspended accounts cannot remove listings');
    }
    const listing = this.state.casualResaleListings.find((l) => l.id === listingId);
    if (!listing) throw new Error('Listing not found');
    if (listing.sellerId !== actorId && actor.role !== 'super_admin') {
      throw new Error('Only the listing owner or Super Admin can remove this listing');
    }
    listing.listingStatus = 'removed';
    for (const offer of this.state.casualOffers) {
      if (offer.listingId === listingId && (offer.status === 'pending' || offer.status === 'countered')) {
        offer.status = 'rejected';
      }
    }
    this.saveToStorage();
    return listing;
  }

  /** Update a one-time listing; raising price to >= ₹500 triggers Super Admin approval */
  public updateCasualListing(params: {
    sellerId: string;
    listingId: string;
    title?: string;
    description?: string;
    pricePaise?: number;
    pickupZone?: string;
  }): CasualResaleListing {
    const user = this.state.users[params.sellerId];
    if (!user || user.isSuspended) {
      throw new Error('Suspended or unknown users cannot edit listings');
    }
    const listing = this.state.casualResaleListings.find(
      (l) => l.id === params.listingId && l.sellerId === params.sellerId
    );
    if (!listing) throw new Error('Listing not found');
    if (listing.listingStatus !== 'active') {
      throw new Error('Only active listings can be edited');
    }

    const nowMs = Date.now();
    if (params.title !== undefined) listing.title = params.title.trim();
    if (params.description !== undefined) listing.description = params.description.trim();
    if (params.pickupZone !== undefined) listing.pickupZone = params.pickupZone.trim();

    if (params.pricePaise !== undefined) {
      if (!Number.isInteger(params.pricePaise) || params.pricePaise <= 0) {
        throw new Error('Listing price must be positive integer paise');
      }
      const crossedThreshold = listing.pricePaise < 50000 && params.pricePaise >= 50000;
      listing.pricePaise = params.pricePaise;
      if (crossedThreshold) {
        listing.approvalStatus = 'pending';
        this.state.approvalRequests.unshift({
          id: `apr-${listing.id}-${nowMs}`,
          category: 'resale_listing',
          applicantId: params.sellerId,
          targetId: listing.id,
          title: `Resale Price >= ₹500 Approval: ${listing.title}`,
          summary: `Updated to ₹${(listing.pricePaise / 100).toFixed(2)} (requires admin approval)`,
          status: 'pending',
          history: [{ status: 'pending', atMs: nowMs }],
          createdAtMs: nowMs,
        });
      }
    }

    this.saveToStorage();
    return listing;
  }

  public withdrawCasualListing(sellerId: string, listingId: string) {
    const listing = this.state.casualResaleListings.find(
      (l) => l.id === listingId && l.sellerId === sellerId
    );
    if (!listing) throw new Error('Listing not found');
    if (listing.listingStatus === 'reserved' || listing.listingStatus === 'sold') {
      throw new Error('Cannot withdraw a reserved or sold listing');
    }
    listing.listingStatus = 'withdrawn';
    listing.withdrawnAtMs = Date.now();
    this.saveToStorage();
  }

  public toggleSaveResaleListing(userId: string, listingId: string): boolean {
    const current = this.state.savedResaleIdsByUser[userId] ?? [];
    const exists = current.includes(listingId);
    this.state.savedResaleIdsByUser[userId] = exists
      ? current.filter((id) => id !== listingId)
      : [...current, listingId];
    this.saveToStorage();
    return !exists;
  }

  public reviewCasualListing(params: {
    adminId: string;
    listingId: string;
    decision: 'approved' | 'rejected' | 'changes_requested';
    reason?: string;
  }) {
    this.assertSuperAdmin(params.adminId);
    const listing = this.state.casualResaleListings.find((l) => l.id === params.listingId);
    if (!listing) throw new Error('Listing not found');
    const nowMs = Date.now();
    listing.approvalStatus = params.decision;
    const apr = this.state.approvalRequests.find((r) => r.targetId === listing.id);
    if (apr) {
      apr.status = params.decision;
      apr.decisionReason = params.reason;
      apr.decidedBy = params.adminId;
      apr.decidedAtMs = nowMs;
      apr.history.push({ status: params.decision, reason: params.reason, by: params.adminId, atMs: nowMs });
    }
    this.saveToStorage();
  }

  public makeCasualOffer(params: {
    buyerId: string;
    listingId: string;
    offeredPaise: number;
  }): CasualOffer {
    const buyer = this.state.users[params.buyerId];
    if (!buyer || buyer.registrationStatus !== 'approved' || buyer.isSuspended) {
      throw new Error('Active authenticated customer account required');
    }
    const listing = this.state.casualResaleListings.find((l) => l.id === params.listingId);
    if (!listing || listing.approvalStatus !== 'approved' || listing.listingStatus !== 'active') {
      throw new Error('Listing is unavailable');
    }
    if (listing.sellerId === params.buyerId) {
      throw new Error('Cannot make an offer on your own listing');
    }
    if (!Number.isInteger(params.offeredPaise) || params.offeredPaise <= 0) {
      throw new Error('Offer must be positive integer paise');
    }
    const nowMs = Date.now();
    const offer: CasualOffer = {
      id: `off-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
      listingId: listing.id,
      buyerId: params.buyerId,
      buyerName: buyer.displayName,
      offeredPaise: params.offeredPaise,
      status: 'pending',
      history: [{ actor: 'buyer', action: 'offer_submitted', amountPaise: params.offeredPaise, atMs: nowMs }],
      createdAtMs: nowMs,
    };
    this.state.casualOffers.unshift(offer);
    this.saveToStorage();
    return offer;
  }

  public withdrawCasualOffer(buyerId: string, offerId: string) {
    const offer = this.state.casualOffers.find((o) => o.id === offerId && o.buyerId === buyerId);
    if (!offer) throw new Error('Offer not found');
    if (offer.status === 'accepted') throw new Error('Cannot withdraw an accepted offer');
    const nowMs = Date.now();
    offer.status = 'withdrawn';
    offer.withdrawnAtMs = nowMs;
    offer.history.push({ actor: 'buyer', action: 'withdrawn', atMs: nowMs });
    this.saveToStorage();
  }

  private createResaleReservationTx(params: {
    listing: CasualResaleListing;
    buyerId: string;
    finalAgreedPaise: number;
    paymentMethod: PaymentMethod;
    pickupAppointment: string;
  }): ResaleTransaction {
    if (params.listing.listingStatus !== 'active') {
      throw new Error('Listing is already reserved or sold');
    }
    const nowMs = Date.now();
    params.listing.listingStatus = 'reserved';

    // Reject competing pending/countered offers so no two buyers can purchase the same unique item
    for (const o of this.state.casualOffers) {
      if (o.listingId === params.listing.id && (o.status === 'pending' || o.status === 'countered')) {
        o.status = 'rejected';
      }
    }

    const tx: ResaleTransaction = {
      id: `RTX-${this.state.resaleTransactions.length + 101}`,
      listingId: params.listing.id,
      listingTitle: params.listing.title,
      sellerId: params.listing.sellerId,
      buyerId: params.buyerId,
      finalAgreedPaise: params.finalAgreedPaise,
      buyerFeePaise: 0,
      oneTimeSellerFeePaise: 0, // Calculated only upon successful completion
      paymentMethod: params.paymentMethod,
      pickupLocation: params.listing.pickupZone,
      pickupAppointment: params.pickupAppointment || 'Today, 6:00 PM',
      pickupCode: generateFourDigitCode(),
      status: 'reserved',
      createdAtMs: nowMs,
    };
    this.state.resaleTransactions.unshift(tx);
    this.saveToStorage();
    return tx;
  }

  public buyNowCasualListing(params: {
    buyerId: string;
    listingId: string;
    paymentMethod: PaymentMethod;
    pickupAppointment?: string;
  }): ResaleTransaction {
    const buyer = this.state.users[params.buyerId];
    if (!buyer || buyer.registrationStatus !== 'approved' || buyer.isSuspended) {
      throw new Error('Active authenticated customer account required');
    }
    const listing = this.state.casualResaleListings.find((l) => l.id === params.listingId);
    if (!listing || listing.approvalStatus !== 'approved' || listing.listingStatus !== 'active') {
      throw new Error('Listing is unavailable');
    }
    return this.createResaleReservationTx({
      listing,
      buyerId: params.buyerId,
      finalAgreedPaise: listing.pricePaise,
      paymentMethod: params.paymentMethod,
      pickupAppointment: params.pickupAppointment || 'Today, 6:00 PM',
    });
  }

  public respondCasualOffer(params: {
    sellerId: string;
    offerId: string;
    decision: 'accepted' | 'rejected' | 'countered';
    counterPaise?: number;
    pickupAppointment?: string;
  }): { offer: CasualOffer; transaction?: ResaleTransaction } {
    const offer = this.state.casualOffers.find((o) => o.id === params.offerId);
    if (!offer) throw new Error('Offer not found');
    const listing = this.state.casualResaleListings.find((l) => l.id === offer.listingId);
    if (!listing || listing.sellerId !== params.sellerId) {
      throw new Error('Unauthorized');
    }
    if (offer.status !== 'pending' && offer.status !== 'countered') {
      throw new Error('Offer is no longer active');
    }

    const nowMs = Date.now();
    if (params.decision === 'countered') {
      if (!params.counterPaise || !Number.isInteger(params.counterPaise) || params.counterPaise <= 0) {
        throw new Error('Valid counteroffer amount required');
      }
      offer.status = 'countered';
      offer.counterPaise = params.counterPaise;
      offer.history.push({ actor: 'seller', action: 'countered', amountPaise: params.counterPaise, atMs: nowMs });
      this.saveToStorage();
      return { offer };
    }

    if (params.decision === 'rejected') {
      offer.status = 'rejected';
      offer.history.push({ actor: 'seller', action: 'rejected', atMs: nowMs });
      this.saveToStorage();
      return { offer };
    }

    offer.status = 'accepted';
    offer.history.push({ actor: 'seller', action: 'accepted', amountPaise: offer.offeredPaise, atMs: nowMs });
    if (offer.offeredPaise >= 50000 && listing.pricePaise < 50000) {
      listing.pricePaise = offer.offeredPaise;
      listing.approvalStatus = 'pending';
      this.state.approvalRequests.unshift({
        id: `apr-${listing.id}-neg-${nowMs}`,
        category: 'resale_listing',
        applicantId: listing.sellerId,
        targetId: listing.id,
        title: `Negotiated Price >= ₹500 Approval: ${listing.title}`,
        summary: `Negotiated to ₹${(offer.offeredPaise / 100).toFixed(2)} — requires Super Admin approval`,
        status: 'pending',
        history: [{ status: 'pending', atMs: nowMs }],
        createdAtMs: nowMs,
      });
      this.saveToStorage();
      throw new Error('Negotiated price >= ₹500 requires Super Admin approval before completion');
    }
    const transaction = this.createResaleReservationTx({
      listing,
      buyerId: offer.buyerId,
      finalAgreedPaise: offer.offeredPaise,
      paymentMethod: 'upi_pickup',
      pickupAppointment: params.pickupAppointment || 'Today, 6:00 PM',
    });
    return { offer, transaction };
  }

  public respondToCounterOffer(params: {
    buyerId: string;
    offerId: string;
    decision: 'accepted' | 'rejected';
    pickupAppointment?: string;
  }): { offer: CasualOffer; transaction?: ResaleTransaction } {
    const offer = this.state.casualOffers.find(
      (o) => o.id === params.offerId && o.buyerId === params.buyerId
    );
    if (!offer || offer.status !== 'countered' || !offer.counterPaise) {
      throw new Error('No active counteroffer found');
    }
    const listing = this.state.casualResaleListings.find((l) => l.id === offer.listingId);
    if (!listing || listing.listingStatus !== 'active') {
      throw new Error('Listing is no longer available');
    }

    const nowMs = Date.now();
    if (params.decision === 'rejected') {
      offer.status = 'rejected';
      offer.history.push({ actor: 'buyer', action: 'counter_rejected', atMs: nowMs });
      this.saveToStorage();
      return { offer };
    }

    offer.status = 'accepted';
    offer.history.push({ actor: 'buyer', action: 'counter_accepted', amountPaise: offer.counterPaise, atMs: nowMs });
    if (offer.counterPaise >= 50000 && listing.pricePaise < 50000) {
      listing.pricePaise = offer.counterPaise;
      listing.approvalStatus = 'pending';
      this.state.approvalRequests.unshift({
        id: `apr-${listing.id}-cneg-${nowMs}`,
        category: 'resale_listing',
        applicantId: listing.sellerId,
        targetId: listing.id,
        title: `Counteroffer >= ₹500 Approval: ${listing.title}`,
        summary: `Counteroffer ₹${(offer.counterPaise / 100).toFixed(2)} — requires Super Admin approval`,
        status: 'pending',
        history: [{ status: 'pending', atMs: nowMs }],
        createdAtMs: nowMs,
      });
      this.saveToStorage();
      throw new Error('Negotiated price >= ₹500 requires Super Admin approval before completion');
    }
    const transaction = this.createResaleReservationTx({
      listing,
      buyerId: params.buyerId,
      finalAgreedPaise: offer.counterPaise,
      paymentMethod: 'upi_pickup',
      pickupAppointment: params.pickupAppointment || 'Today, 6:00 PM',
    });
    return { offer, transaction };
  }

  /** Completes one-time resale handover and calculates ₹19 (or ₹0) fee exactly once */
  public completeResaleTransaction(params: {
    sellerId: string;
    transactionId: string;
    paymentMethod: PaymentMethod;
    pickupCode: string;
  }): { transaction: ResaleTransaction; feeRecord: OneTimeFeeRecord } {
    const tx = this.state.resaleTransactions.find((t) => t.id === params.transactionId);
    if (!tx) throw new Error('Resale transaction not found');
    if (tx.sellerId !== params.sellerId) {
      throw new Error('Only the assigned seller can complete this handover');
    }
    if (tx.status !== 'reserved') {
      throw new Error('Transaction is not in reserved state');
    }
    if (tx.pickupCode !== params.pickupCode.trim()) {
      throw new Error('Incorrect 4-digit pickup code');
    }
    if (this.state.oneTimeFeeRecords.some((f) => f.transactionId === tx.id)) {
      throw new Error('Duplicate one-time transaction fee prevented');
    }

    const nowMs = Date.now();
    const feePaise = calculateOneTimeSellerFeePaise(tx.finalAgreedPaise);

    tx.status = 'completed';
    tx.paymentMethod = params.paymentMethod;
    tx.oneTimeSellerFeePaise = feePaise;
    tx.completedAtMs = nowMs;

    const listing = this.state.casualResaleListings.find((l) => l.id === tx.listingId);
    if (listing) {
      listing.listingStatus = 'sold';
    }

    const feeRecord: OneTimeFeeRecord = {
      id: `OTF-${this.state.oneTimeFeeRecords.length + 101}`,
      sellerId: tx.sellerId,
      listingId: tx.listingId,
      transactionId: tx.id,
      finalSellingPricePaise: tx.finalAgreedPaise,
      feePaise,
      paymentStatus: feePaise === 0 ? 'not_applicable' : 'pending_payment',
      isExempt: false,
      createdAtMs: nowMs,
    };
    this.state.oneTimeFeeRecords.unshift(feeRecord);
    if (tx.buyerId !== tx.sellerId) {
      this.state.leaderboardEvents.push(
        {
          id: `lb-${nowMs}-rb-${tx.id}`,
          eventType: 'buyer_checkout',
          actorId: tx.buyerId,
          referenceId: `resale-buyer:${tx.id}`,
          unitsCount: 1,
          isExcluded: false,
          occurredAtMs: nowMs,
        },
        {
          id: `lb-${nowMs}-rs-${tx.id}`,
          eventType: 'resale_sale',
          actorId: tx.sellerId,
          referenceId: `resale:${tx.id}`,
          unitsCount: 1,
          isExcluded: false,
          occurredAtMs: nowMs,
        }
      );
    }
    this.state.auditLogs.unshift({
      id: `aud-rtx-${nowMs}-${tx.id}`,
      actorId: params.sellerId,
      action: 'resale_transaction_completed',
      targetTable: 'resale_transactions',
      targetId: tx.id,
      metadata: { finalAgreedPaise: tx.finalAgreedPaise, feePaise },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return { transaction: tx, feeRecord };
  }

  public cancelResaleTransaction(params: {
    actorId: string;
    transactionId: string;
    reason: string;
  }): ResaleTransaction {
    const tx = this.state.resaleTransactions.find((t) => t.id === params.transactionId);
    if (!tx) throw new Error('Resale transaction not found');
    if (tx.buyerId !== params.actorId && tx.sellerId !== params.actorId) {
      throw new Error('Unauthorized');
    }
    if (tx.status !== 'reserved') {
      throw new Error('Only reserved transactions can be cancelled');
    }
    tx.status = 'cancelled';
    tx.cancellationReason = params.reason.trim();
    tx.oneTimeSellerFeePaise = 0;

    const listing = this.state.casualResaleListings.find((l) => l.id === tx.listingId);
    if (listing) {
      listing.listingStatus = 'active';
    }
    this.saveToStorage();
    return tx;
  }

  public submitOneTimeFeePayment(params: {
    sellerId: string;
    feeRecordId: string;
    paymentMethod: PaymentMethod;
  }): OneTimeFeeRecord {
    const rec = this.state.oneTimeFeeRecords.find(
      (f) => f.id === params.feeRecordId && f.sellerId === params.sellerId
    );
    if (!rec) throw new Error('Fee record not found');
    if (rec.feePaise === 0) throw new Error('No fee due on sales below ₹500');
    if (rec.paymentStatus !== 'pending_payment') {
      throw new Error('Duplicate ₹19 fee submission prevented');
    }
    rec.paymentMethod = params.paymentMethod;
    rec.paymentStatus = 'pending_verification';
    this.saveToStorage();
    return rec;
  }

  public verifyOneTimeFeePayment(adminId: string, feeRecordId: string): OneTimeFeeRecord {
    this.assertSuperAdmin(adminId);
    const rec = this.state.oneTimeFeeRecords.find((f) => f.id === feeRecordId);
    if (!rec) throw new Error('Fee record not found');
    if (rec.paymentStatus === 'verified') {
      throw new Error('Fee already verified');
    }
    const nowMs = Date.now();
    rec.paymentStatus = 'verified';
    rec.verifiedAtMs = nowMs;
    rec.verifyingAdminId = adminId;
    rec.receiptReference = `AK-19-${nowMs.toString().slice(-6)}`;
    this.state.auditLogs.unshift({
      id: `aud-19-${nowMs}-${rec.id}`,
      actorId: adminId,
      action: 'onetime_fee_verified',
      targetTable: 'one_time_fee_records',
      targetId: rec.id,
      metadata: { feePaise: rec.feePaise, receipt: rec.receiptReference },
      createdAtMs: nowMs,
    });
    this.saveToStorage();
    return rec;
  }

  public grantOneTimeFeeExemption(adminId: string, feeRecordId: string, reason: string) {
    this.assertSuperAdmin(adminId);
    const rec = this.state.oneTimeFeeRecords.find((f) => f.id === feeRecordId);
    if (!rec) throw new Error('Fee record not found');
    rec.isExempt = true;
    rec.exemptionReason = reason.trim();
    rec.paymentStatus = 'exempt';
    rec.verifiedAtMs = Date.now();
    rec.verifyingAdminId = adminId;
    this.saveToStorage();
    return rec;
  }

  public recordPlatformExpense(adminId: string, title: string, amountPaise: number, notes?: string) {
    this.assertSuperAdmin(adminId);
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new Error('Amount must be positive integer paise');
    }
    const exp: PlatformExpense = {
      id: `pexp-${Date.now()}`,
      title: title.trim(),
      amountPaise,
      recordedBy: adminId,
      notes,
      createdAtMs: Date.now(),
    };
    this.state.platformExpenses.unshift(exp);
    this.saveToStorage();
    return exp;
  }

  public getPlatformFinancialSummary(adminId: string) {
    this.assertSuperAdmin(adminId);
    const retailActivationCollectedPaise = this.state.platformActivationLedger
      .filter((l) => l.entryKind === 'activation_receipt')
      .reduce((s, l) => s + l.amountPaise, 0);
    const oneTimeFeesCollectedPaise = this.state.oneTimeFeeRecords
      .filter((f) => f.paymentStatus === 'verified')
      .reduce((s, f) => s + f.feePaise, 0);
    const oneTimeFeesPendingPaise = this.state.oneTimeFeeRecords
      .filter((f) => f.paymentStatus === 'pending_payment' || f.paymentStatus === 'pending_verification')
      .reduce((s, f) => s + f.feePaise, 0);
    const totalPlatformExpensesPaise = this.state.platformExpenses.reduce(
      (s, e) => s + e.amountPaise,
      0
    );
    const grossPlatformIncomePaise = retailActivationCollectedPaise + oneTimeFeesCollectedPaise;
    return {
      retailActivationCollectedPaise,
      oneTimeFeesCollectedPaise,
      oneTimeFeesPendingPaise,
      totalPlatformExpensesPaise,
      grossPlatformIncomePaise,
      netPlatformIncomePaise: grossPlatformIncomePaise - totalPlatformExpensesPaise,
    };
  }

  public toggleEmergencyClosure(adminId: string, closed: boolean, reason?: string) {
    this.assertSuperAdmin(adminId);
    this.state.emergencyClosed = closed;
    this.state.emergencyReason = reason;
    this.state.auditLogs.unshift({
      id: `aud-emerg-${Date.now()}`,
      actorId: adminId,
      action: closed ? 'emergency_marketplace_closed' : 'emergency_marketplace_reopened',
      targetTable: 'marketplace_settings',
      targetId: '1',
      metadata: { reason },
      createdAtMs: Date.now(),
    });
    this.saveToStorage();
  }

  public fileComplaint(params: {
    reporterId: string;
    targetType: string;
    targetId: string;
    reason: string;
  }): ComplaintRecord {
    const c: ComplaintRecord = {
      id: `cmp-${Date.now()}`,
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: params.targetId,
      reason: params.reason.trim(),
      status: 'open',
      createdAtMs: Date.now(),
    };
    this.state.complaints.unshift(c);
    this.saveToStorage();
    return c;
  }

  public resolveComplaint(
    adminId: string,
    complaintId: string,
    status: 'resolved' | 'dismissed',
    notes: string
  ) {
    this.assertSuperAdmin(adminId);
    const c = this.state.complaints.find((x) => x.id === complaintId);
    if (!c) throw new Error('Complaint not found');
    c.status = status;
    c.resolutionNotes = notes;
    c.resolvedBy = adminId;
    this.saveToStorage();
  }

  public getSuperAdminStats(adminId: string) {
    this.assertSuperAdmin(adminId);
    const allUsers = Object.values(this.state.users);
    const students = allUsers.filter((u) => u.role !== 'super_admin');
    const acts = this.state.sellerActivationRecords;
    const completedOrders = this.state.sellerOrders.filter((o) => o.status === 'completed');

    return {
      totalRegisteredStudents: students.length,
      approvedCustomers: students.filter((u) => u.registrationStatus === 'approved').length,
      pendingCustomerApprovals: this.state.customerRegistrations.filter(
        (r) => r.status === 'pending'
      ).length,
      approvedSellers: acts.filter(
        (a) => a.activationStatus === 'activated' || a.activationStatus === 'exempt'
      ).length,
      pendingSellerApplications: this.state.sellerApplications.filter(
        (a) => a.status === 'pending'
      ).length,
      pendingActivationFees: acts.filter(
        (a) => a.activationStatus === 'pending_payment' || a.activationStatus === 'pending_verification'
      ).length,
      verifiedActivationReceipts: this.state.platformActivationLedger.filter(
        (l) => l.entryKind === 'activation_receipt'
      ).length,
      totalCollectedActivationFeesPaise: this.state.platformActivationLedger
        .filter((l) => l.entryKind === 'activation_receipt')
        .reduce((s, l) => s + l.amountPaise, 0),
      authorizedFeeExemptions: acts.filter((a) => a.isExempt).length,
      activeStores: this.state.stores.filter(
        (s) => s.approvalStatus === 'approved' && s.isOpen
      ).length,
      approvedProducts: this.state.products.filter(
        (p) => p.approvalStatus === 'approved' && !p.isArchived
      ).length,
      activeReservations: this.state.sellerOrders.filter((o) => o.status === 'reserved').length,
      completedOrders: completedOrders.length,
      cancelledOrders: this.state.sellerOrders.filter((o) => o.status === 'cancelled').length,
      marketplaceSalesVolumePaise: completedOrders.reduce((s, o) => s + o.subtotalPaise, 0),
      openComplaints: this.state.complaints.filter((c) => c.status === 'open').length,
    };
  }

  /** Computes actual metrics from engine state only (zero fabricated numbers) */
  public getSellerOverviewMetrics(
    sellerId: string,
    storeId: Store['id'],
    nowMs = Date.now()
  ): SellerOverviewMetrics {
    this.assertStoreOwner(sellerId, storeId);
    const storeProducts = this.state.products.filter(
      (p) => p.storeId === storeId && !p.isArchived
    );
    const storeOrders = this.state.sellerOrders.filter((o) => o.storeId === storeId);
    const storeOffline = this.state.offlineSales.filter((s) => s.storeId === storeId);
    const storeExpenses = this.state.sellerExpenses.filter((e) => e.storeId === storeId);

    const todayCompletedOnline = storeOrders.filter(
      (o) => o.status === 'completed' && o.completedAtMs && isSameLocalDay(o.completedAtMs, nowMs)
    );
    const todayOffline = storeOffline.filter((s) => isSameLocalDay(s.soldAtMs, nowMs));

    const todayCompletedOnlinePaise = todayCompletedOnline.reduce(
      (sum, o) => sum + o.subtotalPaise,
      0
    );
    const todayOfflinePaise = todayOffline.reduce((sum, s) => sum + s.totalPaise, 0);
    const todayRevenuePaise = todayCompletedOnlinePaise + todayOfflinePaise;

    // Calculate realized profit ONLY when cost data is available on sold batches
    let todayCogsPaise = 0;
    let todayProfitRevenuePaise = 0;
    let hasAnyCostData = false;

    for (const o of todayCompletedOnline) {
      const pay = this.state.paymentRecords.find((p) => p.sellerOrderId === o.id);
      if (pay && pay.cogsPaise !== null) {
        hasAnyCostData = true;
        todayCogsPaise += pay.cogsPaise;
        todayProfitRevenuePaise += o.subtotalPaise;
      }
    }
    for (const off of todayOffline) {
      if (off.cogsPaise !== null) {
        hasAnyCostData = true;
        todayCogsPaise += off.cogsPaise;
        todayProfitRevenuePaise += off.totalPaise;
      }
    }

    const completedOnlineMonthPaise = storeOrders
      .filter((o) => o.status === 'completed')
      .reduce((sum, o) => sum + o.subtotalPaise, 0);

    const offlineSalesMonthPaise = storeOffline.reduce((sum, s) => sum + s.totalPaise, 0);
    const totalExpensesPaise = storeExpenses.reduce((sum, e) => sum + e.amountPaise, 0);

    // Zero recurring monthly fee & 0% sales commission
    const outstandingPlatformFeePaise = 0;

    return {
      todayCompletedSalesCount: todayCompletedOnline.length + todayOffline.length,
      todayRevenuePaise,
      todayRealizedProfitPaise: hasAnyCostData ? todayProfitRevenuePaise - todayCogsPaise : null,
      pendingOrdersCount: storeOrders.filter((o) => o.status === 'reserved').length,
      availableInventoryUnits: storeProducts.reduce((sum, p) => sum + getAvailableStock(p), 0),
      reservedInventoryUnits: storeProducts.reduce((sum, p) => sum + p.reservedStock, 0),
      lowStockProducts: storeProducts.filter(
        (p) => getAvailableStock(p) <= p.lowStockThreshold
      ),
      outstandingPlatformFeePaise,
      completedOnlineMonthPaise,
      offlineSalesMonthPaise,
      totalExpensesPaise,
    };
  }

  public getOrdersForActor(actorId: string): SellerOrder[] {
    const actor = this.state.users[actorId];
    if (!actor) return [];
    if (actor.role === 'super_admin') return this.state.sellerOrders;
    return this.state.sellerOrders.filter(
      (so) => so.customerId === actorId || so.sellerId === actorId
    );
  }

  public updateProductPriceAsActor(actorId: string, productId: string, newPricePaise: number) {
    const actor = this.state.users[actorId];
    const product = this.state.products.find((p) => p.id === productId);
    if (!actor || !product) throw new Error('Not found');
    const store = this.state.stores.find((s) => s.id === product.storeId);
    if (actor.role !== 'super_admin' && store?.ownerId !== actorId) {
      throw new Error('Unauthorized: customers cannot modify product prices');
    }
    if (!Number.isInteger(newPricePaise) || newPricePaise <= 0) {
      throw new Error('Price must be positive integer paise');
    }
    product.pricePaise = newPricePaise;
    this.saveToStorage();
  }

  // ==========================================================================
  // PHASE 7: OAUTH AUTO-REGISTRATION, PROFILE SECURITY, DYNAMIC ADMIN & CHAMPIONS
  // ==========================================================================

  /** First-time Google OAuth login automatically provisions an approved student_buyer profile */
  public authenticateGoogleUser(params: {
    authUserId: string;
    email: string;
    displayName: string;
    avatarUrl?: string;
  }): { user: UserProfile; isNew: boolean } {
    const emailNorm = params.email.trim().toLowerCase();
    const existing = Object.values(this.state.users).find(
      (u) => u.id === params.authUserId || u.campusEmail.toLowerCase() === emailNorm
    );
    if (existing) {
      if (params.avatarUrl && !existing.avatarUrl) {
        existing.avatarUrl = params.avatarUrl;
      }
      this.saveToStorage();
      return { user: existing, isNew: false };
    }

    const nowMs = Date.now();
    const user: UserProfile = {
      id: params.authUserId,
      campusEmail: emailNorm,
      displayName: params.displayName.trim() || emailNorm.split('@')[0],
      avatarUrl: params.avatarUrl,
      hostelBlock: 'Campus Hostel',
      role: 'student_buyer',
      registrationStatus: 'approved',
      studentVerified: true,
      isSuspended: false,
      leaderboardOptIn: false,
    };
    this.state.users[user.id] = user;
    this.state.auditLogs.unshift({
      id: `aud-oauth-${nowMs}-${user.id}`,
      actorId: user.id,
      action: 'google_oauth_auto_registered',
      targetTable: 'profiles',
      targetId: user.id,
      metadata: { email: user.campusEmail },
      createdAtMs: nowMs,
    });
    this.saveToStorage();
    return { user, isNew: true };
  }

  /** Profile security: users can only edit safe personal fields, never role/permissions */
  public updateOwnProfile(params: {
    userId: string;
    displayName?: string;
    hostelBlock?: string;
    leaderboardOptIn?: boolean;
    leaderboardAlias?: string;
  }): UserProfile {
    const user = this.state.users[params.userId];
    if (!user) throw new Error('User profile not found');
    if (user.isSuspended) throw new Error('Suspended accounts cannot update profile');

    if (params.displayName !== undefined) {
      const trimmed = params.displayName.trim();
      if (!trimmed) throw new Error('Display name cannot be empty');
      user.displayName = trimmed;
    }
    if (params.hostelBlock !== undefined) user.hostelBlock = params.hostelBlock.trim();
    if (params.leaderboardOptIn !== undefined) user.leaderboardOptIn = params.leaderboardOptIn;
    if (params.leaderboardAlias !== undefined) {
      user.leaderboardAlias = params.leaderboardAlias.trim() || undefined;
    }

    this.saveToStorage();
    return user;
  }

  public createCategory(params: {
    adminId: string;
    name: string;
    slug?: string;
  }): Category {
    this.assertSuperAdmin(params.adminId);
    const name = params.name.trim();
    if (!name) throw new Error('Category name is required');
    const slug = (params.slug?.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).replace(/^-|-$/g, '');
    if (this.state.categories.some((c) => c.id === slug)) {
      throw new Error('Category already exists');
    }
    const nowMs = Date.now();
    const cat: Category = {
      id: slug,
      name,
      iconName: 'tag',
      isEnabled: true,
      createdAtMs: nowMs,
    };
    this.state.categories.push(cat);
    this.saveToStorage();
    return cat;
  }

  public toggleCategory(adminId: string, categoryId: string, isEnabled: boolean): Category {
    this.assertSuperAdmin(adminId);
    const cat = this.state.categories.find((c) => c.id === categoryId);
    if (!cat) throw new Error('Category not found');
    cat.isEnabled = isEnabled;
    this.saveToStorage();
    return cat;
  }

  public assignCategoryToStore(adminId: string, storeId: string, categoryId: string): Store {
    this.assertSuperAdmin(adminId);
    const store = this.state.stores.find((s) => s.id === storeId);
    if (!store) throw new Error('Store not found');
    const cat = this.state.categories.find((c) => c.id === categoryId);
    if (!cat) throw new Error('Category not found');
    if (!store.assignedCategories.includes(categoryId)) {
      store.assignedCategories.push(categoryId);
    }
    this.saveToStorage();
    return store;
  }

  public removeCategoryFromStore(adminId: string, storeId: string, categoryId: string): Store {
    this.assertSuperAdmin(adminId);
    const store = this.state.stores.find((s) => s.id === storeId);
    if (!store) throw new Error('Store not found');
    store.assignedCategories = store.assignedCategories.filter((c) => c !== categoryId);
    this.saveToStorage();
    return store;
  }

  private ensureManualStoreOwnerActivationExemption(
    adminId: string,
    ownerId: string,
    nowMs: number
  ) {
    const alreadyValid = this.state.sellerActivationRecords.some(
      (r) =>
        r.applicantId === ownerId &&
        (r.activationStatus === 'activated' || r.activationStatus === 'exempt')
    );
    if (alreadyValid) return;

    const existing = this.state.sellerActivationRecords.find((r) => r.applicantId === ownerId);
    if (existing) {
      existing.applicationStatus = 'approved';
      existing.isExempt = true;
      existing.exemptionReason = 'Manual Super Admin store authorization';
      existing.activationStatus = 'exempt';
      existing.verifyingAdminId = adminId;
      existing.verifiedAtMs = nowMs;
      existing.activatedAtMs = nowMs;
      return;
    }

    this.state.sellerActivationRecords.unshift({
      id: `act-manual-${nowMs}-${ownerId}`,
      applicantId: ownerId,
      sellerType: 'business_seller',
      applicationStatus: 'approved',
      activationFeePaise: 0,
      isExempt: true,
      exemptionReason: 'Manual Super Admin store authorization',
      activationStatus: 'exempt',
      verifyingAdminId: adminId,
      verifiedAtMs: nowMs,
      activatedAtMs: nowMs,
      refundStatus: 'none',
      createdAtMs: nowMs,
    });
  }

  public adminCreateStore(params: {
    adminId: string;
    name: string;
    ownerId: string;
    pickupLocationHint: string;
    assignedCategories: string[];
  }): Store {
    this.assertSuperAdmin(params.adminId);
    const owner = this.state.users[params.ownerId];
    if (!owner) throw new Error('Assigned store owner user not found');
    const nowMs = Date.now();
    const slug = params.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const store: Store = {
      id: `${slug}-${nowMs.toString().slice(-4)}`,
      name: params.name.trim(),
      ownerId: params.ownerId,
      roomNumber: params.pickupLocationHint.trim(),
      businessTimezone: 'Asia/Kolkata',
      assignedCategories: params.assignedCategories,
      sellerModel: 'business_seller',
      approvalStatus: 'approved',
      isOpen: true,
      vacationMode: false,
      operatingHours: '6:00 PM - 11:30 PM',
      lowStockDefaultThreshold: 3,
      notifyNewOrder: true,
      notifyLowStock: true,
      openingCashPaise: 0,
      openingUpiPaise: 0,
      description: 'Campus Retail Store',
    };
    owner.role = 'business_seller';
    owner.ownedStoreId = store.id;
    owner.registrationStatus = 'approved';
    this.state.stores.push(store);
    this.ensureManualStoreOwnerActivationExemption(params.adminId, params.ownerId, nowMs);
    this.saveToStorage();
    return store;
  }

  public adminAssignStoreOwner(adminId: string, storeId: string, ownerId: string): Store {
    this.assertSuperAdmin(adminId);
    const store = this.state.stores.find((s) => s.id === storeId);
    const owner = this.state.users[ownerId];
    if (!store || !owner) throw new Error('Store or user not found');
    store.ownerId = ownerId;
    owner.role = 'business_seller';
    owner.ownedStoreId = store.id;
    this.ensureManualStoreOwnerActivationExemption(adminId, ownerId, Date.now());
    this.saveToStorage();
    return store;
  }

  public adminRemoveSeller(
    adminId: string,
    storeId: string,
    reason = 'Removed by Super Admin'
  ): { storeId: string; ownerId: string; cancelledOrders: number; unpublishedProducts: number } {
    this.assertSuperAdmin(adminId);
    const store = this.state.stores.find((s) => s.id === storeId);
    if (!store) throw new Error('Store not found');
    const owner = this.state.users[store.ownerId];
    if (!owner) throw new Error('Store owner profile not found');
    if (owner.role === 'super_admin' || store.ownerId === adminId) {
      throw new Error('Primary Super Admin cannot be removed via Seller Management');
    }

    const nowMs = Date.now();
    const cleanReason = reason.trim() || 'Removed by Super Admin';
    let cancelledOrders = 0;

    for (const so of this.state.sellerOrders) {
      if (so.storeId === storeId && so.status === 'reserved') {
        for (const item of so.items) {
          const prod = this.state.products.find((p) => p.id === item.productId);
          if (prod) {
            prod.reservedStock = Math.max(0, prod.reservedStock - item.quantity);
          }
          this.state.inventoryMovements.unshift({
            id: `mov-rel-${nowMs}-${item.productId}`,
            productId: item.productId,
            storeId,
            movementType: 'release',
            quantityDelta: item.quantity,
            referenceType: 'seller_orders',
            referenceId: so.id,
            actorId: adminId,
            notes: `Order cancelled due to seller removal: ${cleanReason}`,
            createdAtMs: nowMs,
          });
        }
        so.status = 'cancelled';
        so.cancelledAtMs = nowMs;
        this.state.notifications.unshift({
          id: `notif-so-cancel-${nowMs}-${so.id}`,
          userId: so.customerId,
          sellerOrderId: so.id,
          kind: 'order_cancelled',
          title: 'Order Cancelled',
          body: `Your pending order from ${store.name} was cancelled because the store was deactivated.`,
          isRead: false,
          createdAtMs: nowMs,
        });
        cancelledOrders += 1;
      }
    }

    store.approvalStatus = 'revoked';
    store.isOpen = false;

    let unpublishedProducts = 0;
    for (const prod of this.state.products) {
      if (prod.storeId === storeId && prod.isActive) {
        prod.isActive = false;
        unpublishedProducts += 1;
      }
    }

    owner.role = 'student_buyer';
    owner.ownedStoreId = undefined;

    for (const rec of this.state.sellerActivationRecords) {
      if (
        rec.applicantId === owner.id &&
        (rec.activationStatus === 'activated' ||
          rec.activationStatus === 'exempt' ||
          rec.activationStatus === 'pending_verification' ||
          rec.activationStatus === 'pending_payment')
      ) {
        rec.activationStatus = 'rejected';
        rec.isExempt = false;
        rec.exemptionReason = cleanReason;
      }
    }

    for (const app of this.state.sellerApplications) {
      if (app.applicantId === owner.id && (app.status === 'approved' || app.status === 'pending')) {
        app.status = 'suspended';
        app.reviewedBy = adminId;
        app.reviewedAtMs = nowMs;
      }
    }

    this.state.notifications.unshift({
      id: `notif-seller-rem-${nowMs}-${owner.id}`,
      userId: owner.id,
      sellerOrderId: storeId,
      kind: 'approval_decision',
      title: 'Seller Access Revoked',
      body: `Your Seller Portal access for ${store.name} has been revoked by Super Admin. Reason: ${cleanReason}`,
      isRead: false,
      createdAtMs: nowMs,
    });

    this.state.auditLogs.unshift({
      id: `aud-rem-${nowMs}-${storeId}`,
      actorId: adminId,
      action: 'seller_removed',
      targetTable: 'stores',
      targetId: storeId,
      metadata: {
        ownerId: owner.id,
        cancelledOrders,
        unpublishedProducts,
        reason: cleanReason,
      },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return { storeId, ownerId: owner.id, cancelledOrders, unpublishedProducts };
  }

  public adminReactivateSeller(
    adminId: string,
    storeId: string,
    reason = 'Reactivated by Super Admin'
  ): Store {
    this.assertSuperAdmin(adminId);
    const store = this.state.stores.find((s) => s.id === storeId);
    if (!store) throw new Error('Store not found');
    const owner = this.state.users[store.ownerId];
    if (!owner || owner.isSuspended) {
      throw new Error('Cannot reactivate a suspended or missing account');
    }

    const nowMs = Date.now();
    const cleanReason = reason.trim() || 'Reactivated by Super Admin';
    store.approvalStatus = 'approved';
    store.isOpen = true;

    if (owner.role !== 'super_admin') {
      owner.role = store.sellerModel === 'founder' ? 'founder' : 'business_seller';
    }
    owner.ownedStoreId = store.id;

    this.ensureManualStoreOwnerActivationExemption(adminId, owner.id, nowMs);
    for (const rec of this.state.sellerActivationRecords) {
      if (rec.applicantId === owner.id && rec.activationStatus !== 'activated') {
        rec.activationStatus = 'exempt';
        rec.isExempt = true;
        rec.exemptionReason = cleanReason;
        rec.verifyingAdminId = adminId;
        rec.verifiedAtMs = nowMs;
        rec.activatedAtMs = nowMs;
      }
    }

    for (const app of this.state.sellerApplications) {
      if (app.applicantId === owner.id && app.status === 'suspended') {
        app.status = 'approved';
        app.reviewedBy = adminId;
        app.reviewedAtMs = nowMs;
      }
    }

    this.state.notifications.unshift({
      id: `notif-seller-react-${nowMs}-${owner.id}`,
      userId: owner.id,
      sellerOrderId: storeId,
      kind: 'approval_decision',
      title: 'Seller Access Reactivated',
      body: `Your Seller Portal access for ${store.name} has been reactivated by Super Admin.`,
      isRead: false,
      createdAtMs: nowMs,
    });

    this.state.auditLogs.unshift({
      id: `aud-react-${nowMs}-${storeId}`,
      actorId: adminId,
      action: 'seller_reactivated',
      targetTable: 'stores',
      targetId: storeId,
      metadata: { ownerId: owner.id, reason: cleanReason },
      createdAtMs: nowMs,
    });

    this.saveToStorage();
    return store;
  }

  public suspendUser(adminId: string, userId: string, reason: string): UserProfile {
    this.assertSuperAdmin(adminId);
    const user = this.state.users[userId];
    if (!user) throw new Error('User not found');
    if (user.role === 'super_admin') throw new Error('Cannot suspend super admin');
    user.isSuspended = true;
    user.suspensionReason = reason.trim();
    const nowMs = Date.now();
    this.state.auditLogs.unshift({
      id: `aud-susp-${nowMs}-${userId}`,
      actorId: adminId,
      action: 'user_suspended',
      targetTable: 'profiles',
      targetId: userId,
      metadata: { reason },
      createdAtMs: nowMs,
    });
    this.saveToStorage();
    return user;
  }

  public reactivateUser(adminId: string, userId: string): UserProfile {
    this.assertSuperAdmin(adminId);
    const user = this.state.users[userId];
    if (!user) throw new Error('User not found');
    user.isSuspended = false;
    user.suspensionReason = undefined;
    this.saveToStorage();
    return user;
  }

  public revokeSellerPermissions(adminId: string, userId: string, reason: string): UserProfile {
    this.assertSuperAdmin(adminId);
    const user = this.state.users[userId];
    if (!user) throw new Error('User not found');
    if (user.role === 'super_admin') throw new Error('Cannot revoke super admin');
    user.role = 'student_buyer';
    user.ownedStoreId = undefined;
    const nowMs = Date.now();
    this.state.auditLogs.unshift({
      id: `aud-rev-${nowMs}-${userId}`,
      actorId: adminId,
      action: 'seller_permissions_revoked',
      targetTable: 'profiles',
      targetId: userId,
      metadata: { reason },
      createdAtMs: nowMs,
    });
    this.saveToStorage();
    return user;
  }

  public getLeaderboard(params: { period: LeaderboardPeriod; nowMs?: number }) {
    const nowMs = params.nowMs ?? Date.now();
    const cutoffMs =
      params.period === 'weekly'
        ? nowMs - 7 * 24 * 60 * 60 * 1000
        : params.period === 'monthly'
          ? nowMs - 30 * 24 * 60 * 60 * 1000
          : 0;
    const cfg = this.state.leaderboardConfig;
    const hiddenSet = new Set(cfg.hiddenUserIds);

    const eligible = this.state.leaderboardEvents.filter((e) => {
      if (e.isExcluded) return false;
      if (e.occurredAtMs < cutoffMs) return false;
      if (hiddenSet.has(e.actorId)) return false;
      const actor = this.state.users[e.actorId];
      if (!actor || actor.isSuspended) return false;
      if (e.eventType !== 'product_unit_sold' && !actor.leaderboardOptIn) return false;
      return true;
    });

    const displayNameFor = (userId: string) => {
      const u = this.state.users[userId];
      if (!u) return 'Student';
      return u.leaderboardAlias?.trim() || u.displayName;
    };

    const aggregateUsers = (type: LeaderboardEvent['eventType']) => {
      const counts = new Map<string, number>();
      for (const ev of eligible) {
        if (ev.eventType === type) {
          counts.set(ev.actorId, (counts.get(ev.actorId) ?? 0) + ev.unitsCount);
        }
      }
      return Array.from(counts.entries())
        .map(([userId, score]) => ({
          userId,
          displayName: displayNameFor(userId),
          score,
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
    };

    const productCounts = new Map<string, number>();
    for (const ev of eligible) {
      if (ev.eventType === 'product_unit_sold' && ev.productId) {
        productCounts.set(ev.productId, (productCounts.get(ev.productId) ?? 0) + ev.unitsCount);
      }
    }
    const popularProducts = Array.from(productCounts.entries())
      .map(([productId, unitsSold]) => {
        const prod = this.state.products.find((p) => p.id === productId);
        return {
          productId,
          name: prod?.name ?? 'Product',
          imageSrc: prod?.imageSrc ?? '/assets/bourbon-100g.jpg',
          unitsSold,
        };
      })
      .sort((a, b) => b.unitsSold - a.unitsSold)
      .slice(0, 10);

    return {
      config: cfg,
      topBuyers: cfg.enabledCategories.topBuyers ? aggregateUsers('buyer_checkout') : [],
      topRetailSellers: cfg.enabledCategories.topRetailSellers ? aggregateUsers('retail_sale') : [],
      topOneTimeSellers: cfg.enabledCategories.topOneTimeSellers ? aggregateUsers('resale_sale') : [],
      popularProducts: cfg.enabledCategories.popularProducts ? popularProducts : [],
    };
  }

  public adminModerateLeaderboard(params: {
    adminId: string;
    config?: Partial<LeaderboardConfig['enabledCategories']>;
    hideUserId?: string;
    unhideUserId?: string;
    excludeEventId?: string;
    restoreEventId?: string;
  }) {
    this.assertSuperAdmin(params.adminId);
    if (params.config) {
      this.state.leaderboardConfig = {
        ...this.state.leaderboardConfig,
        enabledCategories: {
          ...this.state.leaderboardConfig.enabledCategories,
          ...params.config,
        },
      };
    }
    if (params.hideUserId && !this.state.leaderboardConfig.hiddenUserIds.includes(params.hideUserId)) {
      this.state.leaderboardConfig.hiddenUserIds.push(params.hideUserId);
    }
    if (params.unhideUserId) {
      this.state.leaderboardConfig.hiddenUserIds = this.state.leaderboardConfig.hiddenUserIds.filter(
        (id) => id !== params.unhideUserId
      );
    }
    if (params.excludeEventId) {
      const ev = this.state.leaderboardEvents.find((e) => e.id === params.excludeEventId);
      if (ev) ev.isExcluded = true;
    }
    if (params.restoreEventId) {
      const ev = this.state.leaderboardEvents.find((e) => e.id === params.restoreEventId);
      if (ev) ev.isExcluded = false;
    }
    this.saveToStorage();
    return this.state.leaderboardConfig;
  }

  public submitProductRequest(params: {
    userId: string;
    title: string;
    categoryId?: string;
    maxBudgetPaise?: number;
  }): ProductRequestItem {
    const user = this.state.users[params.userId];
    if (!user || user.isSuspended) throw new Error('Active user required');
    const req: ProductRequestItem = {
      id: `preq-${Date.now()}`,
      requesterId: params.userId,
      requesterName: user.displayName,
      title: params.title.trim(),
      categoryId: params.categoryId || 'biscuits',
      maxBudgetPaise: params.maxBudgetPaise ?? 0,
      voterIds: [params.userId],
      createdAtMs: Date.now(),
    };
    this.state.productRequests.unshift(req);
    this.saveToStorage();
    return req;
  }

  public voteProductRequest(userId: string, requestId: string): ProductRequestItem {
    const req = this.state.productRequests.find((r) => r.id === requestId);
    if (!req) throw new Error('Request not found');
    if (!req.voterIds.includes(userId)) {
      req.voterIds.push(userId);
      this.saveToStorage();
    }
    return this.state.productRequests.find((r) => r.id === requestId)!;
  }

  public getBusinessPortfolio(params: {
    sellerId: string;
    storeId: Store['id'];
    timeframe?: PortfolioTimeframe;
    customStart?: string;
    customEnd?: string;
    granularity?: 'daily' | 'weekly' | 'monthly';
    nowMs?: number;
  }) {
    const store = this.assertStoreOwner(params.sellerId, params.storeId);
    const nowMs = params.nowMs ?? Date.now();
    const { portfolio, historySeries, holdings, periodPnL } = {
      portfolio: computeBusinessPortfolio({
        store,
        products: this.state.products,
        batches: this.state.inventoryBatches,
        ledger: this.state.financialLedger,
        receivables: this.state.offlineReceivables,
        sellerOrders: this.state.sellerOrders,
        refunds: this.state.saleRefunds,
        endMs: nowMs,
      }),
      historySeries: buildPortfolioHistorySeries({
        store,
        ledger: this.state.financialLedger,
        batches: this.state.inventoryBatches,
        receivables: this.state.offlineReceivables,
        timeframe: params.timeframe ?? 'ALL',
        customStart: params.customStart,
        customEnd: params.customEnd,
        nowMs,
      }),
      holdings: computeProductHoldings({
        store,
        products: this.state.products,
        batches: this.state.inventoryBatches,
        sellerOrders: this.state.sellerOrders,
        offlineSales: this.state.offlineSales,
        paymentRecords: this.state.paymentRecords,
      }),
      periodPnL: computePeriodProfitLoss({
        store,
        ledger: this.state.financialLedger,
        granularity: params.granularity ?? 'daily',
        startMs: 0,
        endMs: nowMs,
      }),
    };
    return { portfolio, historySeries, holdings, periodPnL };
  }

  /** Safely removes hardcoded demo users from state.users without touching stores, products, inventory, or ledger */
  public purgeDemoUsersForLiveMode(): number {
    const demoIds = new Set(Object.values(DEMO_USERS).map((u) => u.id));
    let removed = 0;
    for (const id of Object.keys(this.state.users)) {
      const u = this.state.users[id];
      if (demoIds.has(id) || u.campusEmail.endsWith('@ak.local')) {
        delete this.state.users[id];
        removed += 1;
      }
    }
    if (removed > 0) {
      this.saveToStorage();
    }
    return removed;
  }

  /** Replaces state.users with genuine database-backed profiles (excluding dev placeholders) */
  public syncLiveProfiles(profiles: UserProfile[]) {
    this.purgeDemoUsersForLiveMode();
    for (const p of profiles) {
      if (p.campusEmail.endsWith('@ak.local')) continue;
      this.state.users[p.id] = p;
    }
    this.saveToStorage();
  }

  /** Syncs store ownership and operational status from Supabase `public.stores` */
  public syncLiveStores(
    remoteStores: Array<{
      id: Store['id'];
      ownerId: string;
      name: string;
      roomNumber: string;
      operatingHours: string;
      isOpen: boolean;
      vacationMode: boolean;
      sellerModel: 'founder' | 'business_seller';
      approvalStatus: Store['approvalStatus'];
    }>
  ) {
    for (const rs of remoteStores) {
      const local = this.state.stores.find((s) => s.id === rs.id);
      if (local) {
        local.ownerId = rs.ownerId;
        local.name = rs.name;
        local.roomNumber = rs.roomNumber;
        local.operatingHours = rs.operatingHours;
        local.isOpen = rs.isOpen;
        local.vacationMode = rs.vacationMode;
        local.sellerModel = rs.sellerModel;
        local.approvalStatus = rs.approvalStatus;
      } else {
        this.state.stores.push({
          id: rs.id,
          ownerId: rs.ownerId,
          name: rs.name,
          roomNumber: rs.roomNumber,
          assignedCategories: [],
          sellerModel: rs.sellerModel,
          approvalStatus: rs.approvalStatus,
          isOpen: rs.isOpen,
          vacationMode: rs.vacationMode,
          operatingHours: rs.operatingHours,
          lowStockDefaultThreshold: 3,
          notifyNewOrder: true,
          notifyLowStock: true,
          businessTimezone: 'Asia/Kolkata',
          openingCashPaise: 0,
          openingUpiPaise: 0,
          description: '',
        });
      }
      const owner = this.state.users[rs.ownerId];
      if (owner) {
        owner.ownedStoreId = rs.approvalStatus === 'approved' ? rs.id : undefined;
      }
    }
    this.saveToStorage();
  }

  public clearCart(userId: string) {
    this.state.cartsByUser[userId] = [];
    this.saveToStorage();
  }

  /** Syncs live products, seller orders, and payment records from Supabase */
  public syncLiveMarketplaceData(params: {
    products?: Array<{
      id: string;
      storeId: Store['id'];
      name: string;
      packInfo: string;
      description: string;
      pricePaise: number;
      physicalStock: number;
      reservedStock: number;
      isActive: boolean;
      imageSrc: string;
      lowStockThreshold: number;
    }>;
    sellerOrders?: SellerOrder[];
    paymentRecords?: PaymentRecord[];
  }) {
    if (params.products && params.products.length > 0) {
      for (const rp of params.products) {
        const local = this.state.products.find((p) => p.id === rp.id);
        if (local) {
          local.pricePaise = rp.pricePaise;
          local.physicalStock = rp.physicalStock;
          local.reservedStock = rp.reservedStock;
          local.isActive = rp.isActive;
          local.lowStockThreshold = rp.lowStockThreshold;
        } else {
          const store = this.state.stores.find((s) => s.id === rp.storeId);
          this.state.products.push({
            id: rp.id,
            storeId: rp.storeId,
            name: rp.name,
            packInfo: rp.packInfo,
            description: rp.description,
            category: store?.assignedCategories[0] ?? 'general',
            pricePaise: rp.pricePaise,
            physicalStock: rp.physicalStock,
            reservedStock: rp.reservedStock,
            isActive: rp.isActive,
            imageSrc: rp.imageSrc,
            approvalStatus: 'approved',
            lowStockThreshold: rp.lowStockThreshold,
            isArchived: false,
            isTestInventory: true,
            cutoutMode: 'dark',
          });
        }
      }
    }

    if (params.sellerOrders) {
      this.state.sellerOrders = params.sellerOrders;
    }

    if (params.paymentRecords) {
      this.state.paymentRecords = params.paymentRecords;
      for (const pr of params.paymentRecords) {
        const so = this.state.sellerOrders.find((o) => o.id === pr.sellerOrderId);
        if (!so) continue;
        const hasSaleEntry = this.state.financialLedger.some(
          (l) => l.referenceType === 'seller_order' && l.referenceId === pr.sellerOrderId && l.entryType === 'online_sale'
        );
        if (!hasSaleEntry) {
          this.appendLedgerEntry({
            storeId: so.storeId,
            sellerId: pr.sellerId,
            entryType: 'online_sale',
            paymentMethod: pr.paymentMethod,
            amountPaise: pr.amountPaise,
            direction: 'credit',
            referenceType: 'seller_order',
            referenceId: pr.sellerOrderId,
            occurredAtMs: pr.completedAtMs,
          });
          this.appendLedgerEntry({
            storeId: so.storeId,
            sellerId: pr.sellerId,
            entryType: pr.paymentMethod === 'cash' ? 'cash_receipt' : 'upi_receipt',
            paymentMethod: pr.paymentMethod,
            amountPaise: pr.amountPaise,
            direction: 'credit',
            referenceType: 'seller_order',
            referenceId: pr.sellerOrderId,
            occurredAtMs: pr.completedAtMs,
          });
        }
      }
    }

    this.saveToStorage();
  }

  /** Syncs categories, applications, activation records, inventory batches, expenses & ledger from Supabase */
  public syncLiveOnboardingAndSellerData(params: {
    categories?: MarketplaceState['categories'];
    storeCategories?: Array<{ storeId: string; categoryId: string }>;
    sellerApplications?: MarketplaceState['sellerApplications'];
    sellerActivationRecords?: MarketplaceState['sellerActivationRecords'];
    inventoryBatches?: MarketplaceState['inventoryBatches'];
    offlineSales?: MarketplaceState['offlineSales'];
    sellerExpenses?: MarketplaceState['sellerExpenses'];
    financialLedger?: MarketplaceState['financialLedger'];
    offlineReceivables?: MarketplaceState['offlineReceivables'];
    casualResaleListings?: MarketplaceState['casualResaleListings'];
    casualOffers?: MarketplaceState['casualOffers'];
  }) {
    if (params.categories && params.categories.length > 0) {
      this.state.categories = params.categories;
    }
    if (params.storeCategories && params.storeCategories.length > 0) {
      for (const store of this.state.stores) {
        const assigned = params.storeCategories
          .filter((sc) => sc.storeId === store.id)
          .map((sc) => sc.categoryId);
        if (assigned.length > 0) {
          store.assignedCategories = assigned;
        }
      }
    }
    if (params.sellerApplications) {
      this.state.sellerApplications = params.sellerApplications;
    }
    if (params.sellerActivationRecords) {
      this.state.sellerActivationRecords = params.sellerActivationRecords;
    }
    if (params.inventoryBatches) {
      this.state.inventoryBatches = params.inventoryBatches;
    }
    if (params.offlineSales) {
      this.state.offlineSales = params.offlineSales;
    }
    if (params.sellerExpenses) {
      this.state.sellerExpenses = params.sellerExpenses;
    }
    if (params.financialLedger) {
      this.state.financialLedger = params.financialLedger;
    }
    if (params.offlineReceivables) {
      this.state.offlineReceivables = params.offlineReceivables;
    }
    if (params.casualResaleListings) {
      this.state.casualResaleListings = params.casualResaleListings;
    }
    if (params.casualOffers) {
      this.state.casualOffers = params.casualOffers;
    }

    // Rebuild approvalRequests from live seller applications & pending verifications
    const derivedRequests: MarketplaceState['approvalRequests'] = [];
    for (const app of this.state.sellerApplications) {
      const applicant = this.state.users[app.applicantId];
      derivedRequests.push({
        id: `appreq-${app.id}`,
        category: 'business_seller_application',
        applicantId: app.applicantId,
        targetId: app.id,
        title: `Retail Seller Application: ${app.storeName}`,
        summary: `${applicant?.displayName ?? app.storeName} • ${app.pickupRoom} • ${app.description || 'Retail seller'}`,
        status: app.status,
        history: [{ status: app.status, atMs: app.createdAtMs }],
        createdAtMs: app.createdAtMs,
      });
    }
    for (const rec of this.state.sellerActivationRecords) {
      if (rec.activationStatus === 'pending_verification') {
        const applicant = this.state.users[rec.applicantId];
        derivedRequests.push({
          id: `actreq-${rec.id}`,
          category: 'activation_fee_verification',
          applicantId: rec.applicantId,
          targetId: rec.id,
          title: 'Verify ₹49 Retail Seller Activation',
          summary: `${applicant?.displayName ?? rec.applicantId} • ${rec.paymentMethod ?? 'upi_pickup'} • Ref: ${rec.transactionReference ?? '—'}`,
          status: 'pending',
          history: [{ status: 'pending', atMs: rec.paidAtMs ?? rec.createdAtMs }],
          createdAtMs: rec.paidAtMs ?? rec.createdAtMs,
        });
      }
    }
    if (derivedRequests.length > 0 || params.sellerApplications || params.sellerActivationRecords) {
      this.state.approvalRequests = derivedRequests;
    }

    this.saveToStorage();
  }
}
