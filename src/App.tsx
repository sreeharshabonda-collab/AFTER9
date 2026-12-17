import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_USERS, formatInr } from './data/mockData';
import {
  ENGINE_STORAGE_KEY,
  MarketplaceEngine,
  createInitialMarketplaceState,
} from './services/marketplaceEngine';
import { NavTab, PaymentMethod, Product } from './types/marketplace';
import { TopBar } from './components/layout/TopBar';
import { BottomNav } from './components/layout/BottomNav';
import { Modal } from './components/ui/Modal';
import { Button } from './components/ui/Button';
import { TransparentShoppingBag } from './components/bag/TransparentShoppingBag';
import { BagPanel } from './components/bag/BagPanel';
import {
  ActiveDragState,
  DragAndFlightLayer,
  FlightItem,
} from './components/bag/DragAndFlightLayer';
import { ShopHomePage } from './pages/ShopHomePage';
import { LoginPage } from './pages/LoginPage';
import {
  cancelSellerOrderInSupabase,
  completeSellerOrderInSupabase,
  confirmOrderInSupabase,
  fetchAllSupabaseProfiles,
  fetchMyPickupCodeInSupabase,
  fetchSupabaseOnboardingAndCatalogData,
  fetchSupabasePaymentRecords,
  fetchSupabaseProducts,
  fetchSupabaseProfile,
  fetchSupabaseSellerOrders,
  fetchSupabaseStores,
  getSupabaseSession,
  isSupabaseConfigured,
  subscribeSupabaseAuth,
} from './lib/supabase';

const ResalePage = lazy(() => import('./pages/ResalePage').then((m) => ({ default: m.ResalePage })));
const LeaderboardPage = lazy(() =>
  import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage }))
);
const OrdersPage = lazy(() => import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const SellerPortal = lazy(() =>
  import('./pages/SellerPortal').then((m) => ({ default: m.SellerPortal }))
);
const OneTimeSellerDashboard = lazy(() =>
  import('./pages/OneTimeSellerDashboard').then((m) => ({ default: m.OneTimeSellerDashboard }))
);
const AdminDashboard = lazy(() =>
  import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

function isPointNearRect(x: number, y: number, rect: DOMRect, margin = 36): boolean {
  return (
    x >= rect.left - margin &&
    x <= rect.right + margin &&
    y >= rect.top - margin &&
    y <= rect.bottom + margin
  );
}

export function App() {
  const engineRef = useRef<MarketplaceEngine | null>(null);
  if (!engineRef.current) {
    if (isSupabaseConfigured && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('ak_marketplace_phase7_v1');
      } catch {
        // ignore storage errors
      }
    }
    engineRef.current = new MarketplaceEngine(undefined, !isSupabaseConfigured);
    engineRef.current.runMaintenanceTick(Date.now());
  }

  const [, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const [activeTab, setActiveTab] = useState<NavTab>('shop');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('ak_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    try {
      localStorage.setItem('ak_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);
  const [activeUserId, setActiveUserId] = useState<string>(DEMO_USERS.buyer.id);
  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured);
  const [hasAuthSession, setHasAuthSession] = useState<boolean>(
    import.meta.env.DEV && !isSupabaseConfigured
  );
  const [isSellerPortalOpen, setIsSellerPortalOpen] = useState(false);
  const [isOneTimeDashboardOpen, setIsOneTimeDashboardOpen] = useState(false);
  const [isAdminDashboardOpen, setIsAdminDashboardOpen] = useState(false);
  const [livePickupCodes, setLivePickupCodes] = useState<Record<string, string>>({});
  const [isMobileBagOpen, setIsMobileBagOpen] = useState(false);
  const [dropPulseKey, setDropPulseKey] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Drag & Flight state
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const [isDropTargetActive, setIsDropTargetActive] = useState(false);
  const [flights, setFlights] = useState<FlightItem[]>([]);

  const desktopBagRef = useRef<HTMLDivElement | null>(null);
  const desktopOpeningRef = useRef<HTMLDivElement | null>(null);
  const mobileBagRef = useRef<HTMLDivElement | null>(null);

  const committedFlightsRef = useRef<Set<string>>(new Set());
  const dragSessionRef = useRef<{
    product: Product;
    originRect: DOMRect;
    startX: number;
    startY: number;
    lastX: number;
    started: boolean;
    committed: boolean;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Periodic authoritative maintenance tick (7m reminder + 8m expiry)
  useEffect(() => {
    const interval = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const { expiredIds, remindedIds } = engine.runMaintenanceTick(Date.now());
      if (expiredIds.length > 0 || remindedIds.length > 0) {
        refresh();
        if (expiredIds.length > 0) {
          showToast(`Reservation ${expiredIds[0]} expired — stock restored`);
        } else if (remindedIds.length > 0) {
          showToast('1 minute left on your pickup reservation!');
        }
      }
    }, 3000);
    return () => window.clearInterval(interval);
  }, [refresh, showToast]);

  const syncLiveMarketplaceFromSupabase = useCallback(
    async (userId: string) => {
      if (!isSupabaseConfigured || !engineRef.current) return;
      const [storesRes, prodRes, ordRes, payRes, extraRes] = await Promise.all([
        fetchSupabaseStores(),
        fetchSupabaseProducts(),
        fetchSupabaseSellerOrders(),
        fetchSupabasePaymentRecords(),
        fetchSupabaseOnboardingAndCatalogData(),
      ]);

      if (!storesRes.error && storesRes.stores.length > 0) {
        engineRef.current.syncLiveStores(
          storesRes.stores.map((s) => ({
            id: s.id,
            ownerId: s.owner_id,
            name: s.name,
            roomNumber: s.pickup_room,
            operatingHours: s.operating_hours,
            isOpen: s.is_open,
            vacationMode: s.vacation_mode,
            sellerModel: s.seller_model,
            approvalStatus:
              s.approval_status === 'pending_approval' ? 'pending' : s.approval_status,
          }))
        );
      }

      const mappedOrders = !ordRes.error
        ? ordRes.orders.map((o) => ({
            id: o.id,
            parentOrderId: o.parent_order_id,
            storeId: o.store_id,
            sellerId: o.seller_id,
            customerId: o.customer_id,
            storeName: o.stores?.name ?? o.store_id,
            roomNumber: o.stores?.pickup_room ?? '',
            items: (o.order_items ?? []).map((it) => ({
              productId: it.product_id,
              name: it.product_name_snapshot,
              packInfo: it.pack_info_snapshot,
              quantity: it.quantity,
              unitPricePaise: it.unit_price_paise,
              lineTotalPaise: it.line_total_paise,
            })),
            subtotalPaise: o.subtotal_paise,
            buyerFeePaise: 0 as const,
            paymentMethod: o.payment_method,
            status: o.status,
            reservedUntilMs: new Date(o.reserved_until).getTime(),
            reminderSentAtMs: o.reminder_sent_at ? new Date(o.reminder_sent_at).getTime() : null,
            completedAtMs: o.completed_at ? new Date(o.completed_at).getTime() : null,
            cancelledAtMs: o.cancelled_at ? new Date(o.cancelled_at).getTime() : null,
            expiredAtMs: o.expired_at ? new Date(o.expired_at).getTime() : null,
            createdAtMs: new Date(o.created_at).getTime(),
          }))
        : undefined;

      engineRef.current.syncLiveMarketplaceData({
        products: !prodRes.error
          ? prodRes.products.map((p) => ({
              id: p.id,
              storeId: p.store_id,
              name: p.name,
              packInfo: p.pack_info,
              description: p.description ?? '',
              pricePaise: p.price_paise,
              physicalStock: p.physical_stock,
              reservedStock: p.reserved_stock,
              isActive: p.is_active,
              imageSrc: p.image_src,
              lowStockThreshold: p.low_stock_threshold,
            }))
          : undefined,
        sellerOrders: mappedOrders,
        paymentRecords: !payRes.error
          ? payRes.payments.map((p) => ({
              id: p.id,
              sellerOrderId: p.seller_order_id,
              sellerId: p.seller_id,
              amountPaise: p.amount_paise,
              paymentMethod: p.payment_method,
              verificationStatus: p.verification_status,
              transactionReference: p.transaction_reference ?? undefined,
              cogsPaise: null,
              completedAtMs: new Date(p.completed_at).getTime(),
            }))
          : undefined,
      });

      if (mappedOrders) {
        const myActiveOrders = mappedOrders.filter(
          (o) => o.customerId === userId && o.status === 'reserved'
        );
        if (myActiveOrders.length > 0) {
          const pinEntries = await Promise.all(
            myActiveOrders.map(async (o) => {
              const res = await fetchMyPickupCodeInSupabase(o.id);
              return res.code ? ([o.id, res.code] as const) : null;
            })
          );
          const nextPins: Record<string, string> = {};
          for (const entry of pinEntries) {
            if (entry) nextPins[entry[0]] = entry[1];
          }
          setLivePickupCodes(nextPins);
        } else {
          setLivePickupCodes({});
        }
      }

      if (extraRes) {
        engineRef.current.syncLiveOnboardingAndSellerData({
          categories: extraRes.categories?.map((c) => ({
            id: c.id,
            name: c.name,
            iconName: c.icon_name,
            isEnabled: c.is_enabled,
            createdAtMs: Date.now(),
          })),
          storeCategories: extraRes.storeCategories?.map((sc) => ({
            storeId: sc.store_id,
            categoryId: sc.category_id,
          })),
          sellerApplications: extraRes.sellerApplications?.map((a) => ({
            id: a.id,
            applicantId: a.applicant_id,
            storeName: a.store_name,
            sellerModel: a.seller_model,
            pickupRoom: a.pickup_room,
            description: a.description,
            status: a.status === 'pending_approval' ? 'pending' : a.status,
            agreedPricingTerms: true,
            createdAtMs: new Date(a.created_at).getTime(),
          })),
          sellerActivationRecords: extraRes.sellerActivationRecords?.map((r) => ({
            id: r.id,
            applicantId: r.applicant_id,
            sellerType: r.seller_type,
            applicationStatus: r.application_status,
            activationFeePaise: r.activation_fee_paise,
            isExempt: r.is_exempt,
            exemptionReason: r.exemption_reason ?? undefined,
            activationStatus: r.activation_status,
            paymentMethod: r.payment_method ?? undefined,
            transactionReference: r.transaction_reference ?? undefined,
            paidAtMs: r.paid_at ? new Date(r.paid_at).getTime() : undefined,
            verifiedAtMs: r.verified_at ? new Date(r.verified_at).getTime() : undefined,
            verifyingAdminId: r.verifying_admin_id ?? undefined,
            activatedAtMs: r.activated_at ? new Date(r.activated_at).getTime() : undefined,
            refundStatus: 'none' as const,
            createdAtMs: new Date(r.created_at).getTime(),
          })),
          inventoryBatches: extraRes.inventoryBatches?.map((b) => ({
            id: b.id,
            productId: b.product_id,
            storeId: b.store_id,
            batchNumber: b.batch_label,
            purchaseDate: b.created_at.slice(0, 10),
            expiryDate: b.expiry_date ?? undefined,
            initialQty: b.initial_qty,
            remainingQty: b.remaining_qty,
            totalCostPaise: b.unit_cost_paise * b.initial_qty,
            deliveryChargePaise: 0,
            voucherDiscountPaise: 0,
            otherExpensePaise: 0,
            allocatedLandedCostPaise: b.unit_cost_paise * b.initial_qty,
            unitCostPaise: b.unit_cost_paise,
            damagedQty: 0,
            expiredQty: 0,
            isTestInventory: b.is_test_inventory,
            createdAtMs: new Date(b.created_at).getTime(),
          })),
          offlineSales: extraRes.offlineSales?.map((s) => ({
            id: s.id,
            storeId: s.store_id,
            sellerId: s.seller_id,
            productId: s.product_id,
            productNameSnapshot: s.product_name_snapshot,
            quantity: s.quantity,
            unitPricePaise: s.unit_price_paise,
            totalPaise: s.total_paise,
            cogsPaise: null,
            paymentMethod: s.payment_method,
            isPaid: s.is_paid,
            customerLabel: s.customer_label ?? undefined,
            notes: s.notes ?? undefined,
            soldAtMs: new Date(s.sold_at).getTime(),
          })),
          sellerExpenses: extraRes.sellerExpenses?.map((e) => ({
            id: e.id,
            storeId: e.store_id,
            sellerId: e.seller_id,
            title: e.title,
            category: e.category,
            amountPaise: e.amount_paise,
            paymentMethod: 'cash',
            expenseDate: e.expense_date,
            notes: e.notes ?? undefined,
            createdAtMs: new Date(e.created_at).getTime(),
          })),
          financialLedger: extraRes.financialLedger?.map((l) => ({
            id: l.id,
            storeId: l.store_id,
            sellerId: l.seller_id,
            entryType: l.entry_type,
            paymentMethod: l.payment_method,
            amountPaise: l.amount_paise,
            direction: l.direction,
            referenceType: l.reference_type,
            referenceId: l.reference_id,
            notes: l.notes ?? undefined,
            occurredAtMs: new Date(l.occurred_at).getTime(),
          })),
          offlineReceivables: extraRes.offlineReceivables?.map((r) => ({
            id: r.id,
            storeId: r.store_id,
            sellerId: r.seller_id,
            customerIdentifier: r.customer_label,
            offlineSaleId: r.offline_sale_id ?? undefined,
            originalAmountPaise: r.original_amount_paise,
            amountReceivedPaise: r.amount_received_paise,
            status: r.status,
            originalDate: r.created_at.slice(0, 10),
            dueDate: r.due_date ?? undefined,
            notes: r.notes ?? undefined,
            createdAtMs: new Date(r.created_at).getTime(),
            updatedAtMs: new Date(r.updated_at).getTime(),
          })),
          casualResaleListings: extraRes.casualResaleListings?.map((l) => ({
            id: l.id,
            sellerId: l.seller_id,
            sellerName: engineRef.current?.getState().users[l.seller_id]?.displayName ?? 'Campus Student',
            title: l.title,
            description: l.description,
            category: l.category,
            condition: l.condition,
            defectDisclosure: l.defect_disclosure,
            missingAccessories: l.missing_accessories,
            pricingMode: l.pricing_mode,
            pricePaise: l.price_paise,
            imageSrc: l.image_src,
            pickupZone: l.pickup_zone,
            approvalStatus: l.approval_status,
            listingStatus: l.listing_status,
            createdAtMs: new Date(l.created_at).getTime(),
          })),
          casualOffers: extraRes.casualOffers?.map((o) => ({
            id: o.id,
            listingId: o.listing_id,
            buyerId: o.buyer_id,
            buyerName: engineRef.current?.getState().users[o.buyer_id]?.displayName ?? 'Campus Buyer',
            offeredPaise: o.offered_paise,
            counterPaise: o.counter_paise ?? undefined,
            status: o.status,
            history: Array.isArray(o.history) ? o.history : [],
            createdAtMs: new Date(o.created_at).getTime(),
          })),
        });
      }

      refresh();
    },
    [refresh]
  );

  // Supabase Google OAuth automatic customer registration & persistent profile sync
  useEffect(() => {
    const syncSession = async (session: Awaited<ReturnType<typeof getSupabaseSession>>) => {
      if (!session?.user) {
        if (isSupabaseConfigured) setHasAuthSession(false);
        setAuthLoading(false);
        return;
      }
      if (!engineRef.current) {
        setAuthLoading(false);
        return;
      }
      if (isSupabaseConfigured) {
        engineRef.current.purgeDemoUsersForLiveMode();
      }
      const meta = session.user.user_metadata as Record<string, string> | undefined;
      const { user, isNew } = engineRef.current.authenticateGoogleUser({
        authUserId: session.user.id,
        email: session.user.email || '',
        displayName: meta?.full_name || meta?.name || session.user.email || 'AFTER9 Student',
        avatarUrl: meta?.avatar_url,
      });

      const { profile, error } = await fetchSupabaseProfile(session.user.id);
      if (error) {
        showToast(`Profile sync error: ${error}`);
      } else if (profile) {
        user.displayName = profile.display_name || user.displayName;
        user.campusEmail = profile.campus_email || user.campusEmail;
        user.avatarUrl = profile.avatar_url ?? user.avatarUrl;
        user.hostelBlock = profile.hostel_block ?? user.hostelBlock;
        user.role = profile.role;
        user.studentVerified = profile.student_verified;
        user.registrationStatus = profile.registration_status;
        user.isSuspended = profile.is_suspended;
        user.suspensionReason = profile.suspension_reason ?? undefined;
        user.leaderboardOptIn = profile.leaderboard_opt_in;
        user.leaderboardAlias = profile.leaderboard_alias ?? undefined;

        if (profile.role === 'super_admin') {
          const { profiles, error: listErr } = await fetchAllSupabaseProfiles();
          if (!listErr && profiles.length > 0) {
            engineRef.current.syncLiveProfiles(
              profiles.map((p) => ({
                id: p.id,
                displayName: p.display_name,
                campusEmail: p.campus_email,
                avatarUrl: p.avatar_url ?? undefined,
                hostelBlock: p.hostel_block ?? undefined,
                role: p.role,
                studentVerified: p.student_verified,
                registrationStatus: p.registration_status,
                isSuspended: p.is_suspended,
                suspensionReason: p.suspension_reason ?? undefined,
                leaderboardOptIn: p.leaderboard_opt_in,
                leaderboardAlias: p.leaderboard_alias ?? undefined,
              }))
            );
          }
        }
      }

      const { stores: remoteStores, error: storesErr } = await fetchSupabaseStores();
      if (!storesErr && remoteStores.length > 0 && engineRef.current) {
        engineRef.current.syncLiveStores(
          remoteStores.map((s) => ({
            id: s.id,
            ownerId: s.owner_id,
            name: s.name,
            roomNumber: s.pickup_room,
            operatingHours: s.operating_hours,
            isOpen: s.is_open,
            vacationMode: s.vacation_mode,
            sellerModel: s.seller_model,
            approvalStatus:
              s.approval_status === 'pending_approval' ? 'pending' : s.approval_status,
          }))
        );
      }

      setActiveUserId(user.id);
      setHasAuthSession(true);
      setAuthLoading(false);
      await syncLiveMarketplaceFromSupabase(user.id);
      if (isNew) {
        showToast(`Welcome to AFTER9, ${user.displayName}!`);
      }
    };

    void getSupabaseSession()
      .then(syncSession)
      .catch(() => setAuthLoading(false));
    const unsubscribe = subscribeSupabaseAuth((_event, session) => {
      void syncSession(session);
    });
    return () => unsubscribe();
  }, [showToast, syncLiveMarketplaceFromSupabase]);

  // Poll live orders & stock from Supabase every 15s while tab is visible, plus on focus
  useEffect(() => {
    if (!isSupabaseConfigured || !hasAuthSession || !activeUserId) return;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncLiveMarketplaceFromSupabase(activeUserId);
    }, 15000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void syncLiveMarketplaceFromSupabase(activeUserId);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hasAuthSession, activeUserId, syncLiveMarketplaceFromSupabase]);

  const engine = engineRef.current!;
  const state = engine.getState();
  const activeUser = state.users[activeUserId] ?? Object.values(state.users)[0] ?? null;
  const isAdminAccount = activeUser?.role === 'super_admin';
  const isOneTimeSellerAccount = Boolean(
    activeUser && !activeUser.isSuspended && activeUser.role !== 'super_admin'
  );
  const ownedStore = activeUser
    ? state.stores.find((s) => s.ownerId === activeUser.id && s.approvalStatus === 'approved') ?? null
    : null;
  const isSellerAccount = Boolean(
    activeUser &&
      ownedStore &&
      (activeUser.role === 'business_seller' ||
        activeUser.role === 'founder' ||
        activeUser.role === 'super_admin')
  );
  const cart = activeUser ? engine.getCart(activeUser.id) : [];
  const visibleOrders = activeUser ? engine.getOrdersForActor(activeUser.id) : [];
  const userNotifications = activeUser
    ? state.notifications.filter((n) => n.userId === activeUser.id)
    : [];

  const getActiveBagRect = useCallback((): DOMRect | null => {
    const desktopEl = desktopOpeningRef.current || desktopBagRef.current;
    if (desktopEl) {
      const rect = desktopEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return rect;
    }
    if (mobileBagRef.current) {
      const rect = mobileBagRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return rect;
    }
    return null;
  }, []);

  const addOneToBag = useCallback(
    (productId: string): boolean => {
      if (!activeUser) return false;
      try {
        engine.addToCart(activeUser.id, productId, 1);
        setDropPulseKey((k) => k + 1);
        refresh();
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Cannot add item');
        return false;
      }
    },
    [activeUser, engine, refresh, showToast]
  );

  // Pointer drag lifecycle
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dx = e.clientX - session.startX;
      const dy = e.clientY - session.startY;
      if (!session.started) {
        if (Math.hypot(dx, dy) < 8) return;
        // On touch devices, allow vertical page scrolling without accidental drags
        if (e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx) * 1.35) {
          dragSessionRef.current = null;
          return;
        }
      }

      session.started = true;
      const vx = e.clientX - session.lastX;
      session.lastX = e.clientX;
      const tiltDeg = Math.max(-16, Math.min(16, vx * 0.75));

      const bagRect = getActiveBagRect();
      const overBag = bagRect ? isPointNearRect(e.clientX, e.clientY, bagRect, 36) : false;
      setIsDropTargetActive(overBag);

      setDragState({
        product: session.product,
        x: e.clientX,
        y: e.clientY,
        tiltDeg,
        originRect: session.originRect,
        phase: 'dragging',
      });
    };

    const handlePointerUp = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;
      dragSessionRef.current = null;
      setIsDropTargetActive(false);

      if (!session.started) {
        setDragState(null);
        return;
      }

      const bagRect = getActiveBagRect();
      const overBag = bagRect ? isPointNearRect(e.clientX, e.clientY, bagRect, 36) : false;

      if (overBag && bagRect && !session.committed) {
        session.committed = true;
        const added = addOneToBag(session.product.id);
        if (added) {
          setDragState({
            product: session.product,
            x: e.clientX,
            y: e.clientY,
            tiltDeg: 0,
            originRect: session.originRect,
            phase: 'dropping',
            dropTargetRect: bagRect,
          });
          window.setTimeout(() => {
            setDragState(null);
          }, 320);
        } else {
          setDragState(null);
        }
      } else {
        setDragState({
          product: session.product,
          x: e.clientX,
          y: e.clientY,
          tiltDeg: 0,
          originRect: session.originRect,
          phase: 'returning',
        });
        window.setTimeout(() => {
          setDragState(null);
        }, 280);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [addOneToBag, getActiveBagRect]);

  const handleStartDrag = (
    product: Product,
    event: React.PointerEvent,
    packetEl: HTMLElement
  ) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    dragSessionRef.current = {
      product,
      originRect: packetEl.getBoundingClientRect(),
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      started: false,
      committed: false,
    };
  };

  const handleAddClick = (product: Product, packetEl: HTMLElement) => {
    const added = addOneToBag(product.id);
    if (!added) return;

    const toRect = getActiveBagRect();
    const fromRect = packetEl.getBoundingClientRect();
    if (!toRect) return;

    const flightId = `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setFlights((prev) => [...prev, { id: flightId, product, fromRect, toRect }]);
  };

  const handleFlightComplete = useCallback((flightId: string) => {
    if (committedFlightsRef.current.has(flightId)) return;
    committedFlightsRef.current.add(flightId);
    setFlights((prev) => prev.filter((f) => f.id !== flightId));
  }, []);

  const handleUpdateQty = (productId: string, delta: number) => {
    try {
      engine.addToCart(activeUser.id, productId, delta);
      refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update quantity');
    }
  };

  const handleRemoveItem = (productId: string) => {
    engine.removeFromCart(activeUser.id, productId);
    refresh();
  };

  const handleConfirmOrder = async (paymentMethod: PaymentMethod) => {
    try {
      const idempotencyKey = `idem-${activeUser.id}-${Date.now()}`;
      if (isSupabaseConfigured && hasAuthSession) {
        const currentCart = engine.getCart(activeUser.id);
        const { error } = await confirmOrderInSupabase({
          userId: activeUser.id,
          cartItems: currentCart,
          idempotencyKey,
          paymentMethod,
        });
        if (error) {
          showToast(error);
          return;
        }
        engine.clearCart(activeUser.id);
        setIsMobileBagOpen(false);
        setActiveTab('orders');
        await syncLiveMarketplaceFromSupabase(activeUser.id);
        showToast('Reserved for 8 minutes! Check Orders for your 4-digit pickup PIN.');
        return;
      }

      const result = engine.confirmOrder({
        customerId: activeUser.id,
        idempotencyKey,
        paymentMethod,
      });
      setIsMobileBagOpen(false);
      setActiveTab('orders');
      refresh();

      if (result.sellerOrders.length > 1) {
        showToast(`Created ${result.sellerOrders.length} separate seller orders (8-min hold)`);
      } else if (result.sellerOrders.length === 1) {
        const code = engine.getCustomerPickupCode(activeUser.id, result.sellerOrders[0].id);
        showToast(`Reserved for 8 minutes! Pickup code: ${code}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not confirm order');
    }
  };

  const handleCancelOrder = async (sellerOrderId: string) => {
    try {
      if (isSupabaseConfigured && hasAuthSession) {
        const { error } = await cancelSellerOrderInSupabase(sellerOrderId);
        if (error) {
          showToast(error);
          return;
        }
        await syncLiveMarketplaceFromSupabase(activeUser.id);
        showToast(`Order ${sellerOrderId} cancelled — stock released`);
        return;
      }
      engine.cancelSellerOrder({ actorId: activeUser.id, sellerOrderId });
      refresh();
      showToast(`Order ${sellerOrderId} cancelled — stock released`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cancel failed');
    }
  };

  const handleCompleteOrder = async (params: {
    sellerOrderId: string;
    paymentMethod: PaymentMethod;
    pickupCode: string;
    reference?: string;
  }): Promise<string | null> => {
    try {
      if (isSupabaseConfigured && hasAuthSession) {
        const { error } = await completeSellerOrderInSupabase({
          sellerOrderId: params.sellerOrderId,
          paymentMethod: params.paymentMethod,
          pickupCode: params.pickupCode,
          reference: params.reference,
        });
        if (error) {
          return error;
        }
        await syncLiveMarketplaceFromSupabase(activeUser.id);
        showToast(`Order ${params.sellerOrderId} completed!`);
        return null;
      }

      engine.completeSellerOrder({
        sellerId: activeUser.id,
        sellerOrderId: params.sellerOrderId,
        paymentMethod: params.paymentMethod,
        pickupCode: params.pickupCode,
        transactionReference: params.reference,
      });
      refresh();
      showToast(`Order ${params.sellerOrderId} completed!`);
      return null;
    } catch (err) {
      refresh();
      return err instanceof Error ? err.message : 'Verification failed';
    }
  };

  const getPickupCode = (sellerOrderId: string): string | null => {
    if (isSupabaseConfigured && hasAuthSession) {
      return livePickupCodes[sellerOrderId] ?? null;
    }
    try {
      return engine.getCustomerPickupCode(activeUser.id, sellerOrderId);
    } catch {
      return null;
    }
  };

  const handleResetDemo = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(ENGINE_STORAGE_KEY);
    }
    engineRef.current = new MarketplaceEngine(createInitialMarketplaceState(), true);
    refresh();
    showToast('Demo state reset');
  };

  const handleLiveRefresh = useCallback(() => {
    if (isSupabaseConfigured && hasAuthSession && activeUserId) {
      void syncLiveMarketplaceFromSupabase(activeUserId);
    } else {
      refresh();
    }
  }, [hasAuthSession, activeUserId, refresh, syncLiveMarketplaceFromSupabase]);

  const activeOrdersCount = useMemo(
    () => visibleOrders.filter((o) => o.status === 'reserved').length,
    [visibleOrders]
  );

  const mobileTotalCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  const mobileTotalPaise = cart.reduce((sum, i) => {
    const p = state.products.find((prod) => prod.id === i.productId);
    return sum + (p ? p.pricePaise * i.quantity : 0);
  }, 0);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0B0D] text-xs text-[#9CA3AF]">
        Checking authentication session...
      </div>
    );
  }

  if (!hasAuthSession || !activeUser) {
    return (
      <LoginPage
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onDevBypass={
          import.meta.env.DEV && !isSupabaseConfigured
            ? () => setHasAuthSession(true)
            : undefined
        }
      />
    );
  }

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#0B0B0D] text-[#F5F5F5] pb-24 sm:pb-12">
      <TopBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setIsSellerPortalOpen(false);
          setIsOneTimeDashboardOpen(false);
          setIsAdminDashboardOpen(false);
          setActiveTab(tab);
        }}
        activeOrdersCount={activeOrdersCount}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        isSellerAccount={isSellerAccount}
        isSellerPortalOpen={isSellerPortalOpen && Boolean(ownedStore)}
        onToggleSellerPortal={() => {
          setIsAdminDashboardOpen(false);
          setIsOneTimeDashboardOpen(false);
          setIsSellerPortalOpen((v) => !v);
        }}
        isOneTimeSellerAccount={isOneTimeSellerAccount}
        isOneTimeDashboardOpen={isOneTimeDashboardOpen}
        onToggleOneTimeDashboard={() => {
          setIsAdminDashboardOpen(false);
          setIsSellerPortalOpen(false);
          setIsOneTimeDashboardOpen((v) => !v);
        }}
        isAdminAccount={isAdminAccount}
        isAdminDashboardOpen={isAdminDashboardOpen}
        onToggleAdminDashboard={() => {
          setIsSellerPortalOpen(false);
          setIsOneTimeDashboardOpen(false);
          setIsAdminDashboardOpen((v) => !v);
        }}
      />

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8">
        {state.emergencyClosed && !isAdminDashboardOpen ? (
          <div className="mb-5 rounded-2xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-xs text-red-200">
            <strong>Marketplace Temporarily Closed:</strong>{' '}
            {state.emergencyReason || 'Emergency closure activated by Super Admin.'}
          </div>
        ) : null}

        <Suspense
          fallback={
            <div className="py-16 text-center text-xs text-[#9CA3AF]">Loading view...</div>
          }
        >
        {isAdminDashboardOpen && isAdminAccount ? (
          <AdminDashboard
            engine={engine}
            admin={activeUser}
            onRefresh={handleLiveRefresh}
            onToast={showToast}
          />
        ) : isSellerPortalOpen && ownedStore ? (
          <SellerPortal
            engine={engine}
            seller={activeUser}
            store={ownedStore}
            onRefresh={handleLiveRefresh}
            onToast={showToast}
            onCompleteOrder={handleCompleteOrder}
          />
        ) : isOneTimeDashboardOpen && !activeUser.isSuspended ? (
          <OneTimeSellerDashboard
            engine={engine}
            seller={activeUser}
            onRefresh={handleLiveRefresh}
            onToast={showToast}
            onClose={() => {
              setIsOneTimeDashboardOpen(false);
              setActiveTab('resale');
            }}
          />
        ) : (
          <>
            {activeTab === 'shop' && (
              <ShopHomePage
                stores={state.stores}
                products={state.products}
                cart={cart}
                isVerifiedStudent={
                  activeUser.studentVerified && activeUser.registrationStatus === 'approved'
                }
                isDropTargetActive={isDropTargetActive}
                dropPulseKey={dropPulseKey}
                draggingProductId={dragState?.product.id ?? null}
                desktopBagRef={desktopBagRef}
                desktopOpeningRef={desktopOpeningRef}
                onStartDrag={handleStartDrag}
                onAddClick={handleAddClick}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
                onConfirmOrder={handleConfirmOrder}
              />
            )}

            {activeTab === 'resale' && (
              <ResalePage
                engine={engine}
                activeUser={activeUser}
                onRefresh={handleLiveRefresh}
                onToast={showToast}
                onSellItemClick={() => {
                  if (!activeUser.isSuspended) {
                    setIsAdminDashboardOpen(false);
                    setIsSellerPortalOpen(false);
                    setIsOneTimeDashboardOpen(true);
                  } else {
                    setActiveTab('profile');
                  }
                }}
              />
            )}

            {activeTab === 'champions' && (
              <LeaderboardPage
                engine={engine}
                currentUserId={activeUser.id}
                isOptedIn={activeUser.leaderboardOptIn}
                onOpenProfile={() => setActiveTab('profile')}
              />
            )}

            {activeTab === 'orders' && (
              <div className="mx-auto max-w-3xl">
                <OrdersPage
                  activeUser={activeUser}
                  orders={visibleOrders}
                  getPickupCode={getPickupCode}
                  onCancelOrder={handleCancelOrder}
                  onCompleteOrder={handleCompleteOrder}
                  onBrowseStores={() => setActiveTab('shop')}
                />
              </div>
            )}

            {activeTab === 'profile' && (
              <ProfilePage
                engine={engine}
                activeUser={activeUser}
                notifications={userNotifications}
                isAuthenticated={hasAuthSession && isSupabaseConfigured}
                onSwitchUser={(id) => {
                  setActiveUserId(id);
                  const switched = state.users[id];
                  setIsSellerPortalOpen(
                    Boolean(switched && (switched.role === 'business_seller' || switched.role === 'founder'))
                  );
                  setIsOneTimeDashboardOpen(Boolean(switched && switched.role === 'casual_seller'));
                  setIsAdminDashboardOpen(Boolean(switched && switched.role === 'super_admin'));
                  refresh();
                }}
                onOpenSellerPortal={() => {
                  setIsAdminDashboardOpen(false);
                  setIsOneTimeDashboardOpen(false);
                  setIsSellerPortalOpen(true);
                }}
                onOpenOneTimeDashboard={() => {
                  setIsAdminDashboardOpen(false);
                  setIsSellerPortalOpen(false);
                  setIsOneTimeDashboardOpen(true);
                }}
                onOpenAdminDashboard={() => {
                  setIsSellerPortalOpen(false);
                  setIsOneTimeDashboardOpen(false);
                  setIsAdminDashboardOpen(true);
                }}
                onRefresh={handleLiveRefresh}
                onToast={showToast}
                onResetDemo={handleResetDemo}
              />
            )}
          </>
        )}
        </Suspense>
      </main>

      {/* Mobile Compact Floating Bag */}
      {!isSellerPortalOpen && !isOneTimeDashboardOpen && !isAdminDashboardOpen && activeTab === 'shop' ? (
        <div className="fixed bottom-16 inset-x-4 z-30 lg:hidden">
          <div
            className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2 shadow-2xl backdrop-blur-xl transition-all ${
              isDropTargetActive
                ? 'border-[#D4AF37] bg-[#19191F] scale-[1.02]'
                : 'border-white/[0.1] bg-[#19191F]/95'
            }`}
          >
            <div className="flex items-center gap-3">
              <TransparentShoppingBag
                cart={cart}
                products={state.products}
                isDropTargetActive={isDropTargetActive}
                dropPulseKey={dropPulseKey}
                bagRef={mobileBagRef}
                compact
              />
              <div>
                <p className="text-xs font-semibold text-[#F5F5F5]">
                  {mobileTotalCount === 0
                    ? 'Your Bag is Empty'
                    : `${mobileTotalCount} ${mobileTotalCount === 1 ? 'packet' : 'packets'}`}
                </p>
                <p className="font-mono text-xs font-bold text-[#D4AF37]">
                  {formatInr(mobileTotalPaise)}
                </p>
              </div>
            </div>

            <Button
              variant={mobileTotalCount > 0 ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setIsMobileBagOpen(true)}
            >
              {mobileTotalCount > 0 ? 'View Bag' : 'Open Bag'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Mobile Expandable Bag Sheet */}
      <Modal
        isOpen={isMobileBagOpen}
        onClose={() => setIsMobileBagOpen(false)}
        title="Your Shopping Bag"
        subtitle="Self-pickup only • Zero buyer fees"
      >
        <BagPanel
          cart={cart}
          products={state.products}
          stores={state.stores}
          isDropTargetActive={false}
          dropPulseKey={dropPulseKey}
          isVerifiedStudent={activeUser.studentVerified}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveItem}
          onConfirmOrder={handleConfirmOrder}
        />
      </Modal>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setIsSellerPortalOpen(false);
          setIsOneTimeDashboardOpen(false);
          setIsAdminDashboardOpen(false);
          setActiveTab(tab);
        }}
        activeOrdersCount={activeOrdersCount}
      />

      <DragAndFlightLayer
        dragState={dragState}
        flights={flights}
        onFlightComplete={handleFlightComplete}
      />

      {toastMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-32 lg:bottom-6 right-4 left-4 sm:left-auto sm:w-auto z-50 rounded-2xl border border-[#D4AF37]/40 bg-[#19191F] px-4 py-3 text-xs font-medium text-[#F5F5F5] shadow-xl"
        >
          {toastMessage}
        </div>
      ) : null}
    </div>
  );
}

export default App;
