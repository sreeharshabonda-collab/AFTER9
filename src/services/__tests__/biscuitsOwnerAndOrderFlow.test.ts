import { describe, expect, it } from 'vitest';
import { MarketplaceEngine } from '../marketplaceEngine';
import { UserProfile } from '../../types/marketplace';

function makeLiveUsers() {
  const superAdminOwner: UserProfile = {
    id: 'google-uuid-founder-001',
    displayName: 'Harsha (Founder & Super Admin)',
    campusEmail: 'founder@campus.edu',
    role: 'super_admin',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    hostelBlock: 'Block A',
  };
  const customerA: UserProfile = {
    id: 'google-uuid-customer-002',
    displayName: 'Student Buyer A',
    campusEmail: 'buyer.a@campus.edu',
    role: 'student_buyer',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    hostelBlock: 'Block B',
  };
  const customerB: UserProfile = {
    id: 'google-uuid-customer-003',
    displayName: 'Student Buyer B (Private)',
    campusEmail: 'buyer.b@campus.edu',
    role: 'student_buyer',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: false,
    hostelBlock: 'Block C',
  };
  const maggiSeller: UserProfile = {
    id: 'google-uuid-maggi-004',
    displayName: 'Nokia (Maggi Owner)',
    campusEmail: 'nokia@campus.edu',
    role: 'business_seller',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    hostelBlock: 'Room 527',
  };
  return { superAdminOwner, customerA, customerB, maggiSeller };
}

function setupSyncedEngine() {
  const engine = new MarketplaceEngine();
  const { superAdminOwner, customerA, customerB, maggiSeller } = makeLiveUsers();

  engine.syncLiveProfiles([superAdminOwner, customerA, customerB, maggiSeller]);
  engine.syncLiveStores([
    {
      id: 'biscuits-store',
      ownerId: superAdminOwner.id,
      name: 'Biscuits Store',
      roomNumber: 'Room 130',
      operatingHours: '21:00 - 02:00',
      isOpen: true,
      vacationMode: false,
      sellerModel: 'founder',
      approvalStatus: 'approved',
    },
    {
      id: 'maggi-store',
      ownerId: maggiSeller.id,
      name: 'Maggi Store',
      roomNumber: 'Room 527',
      operatingHours: '21:00 - 02:30',
      isOpen: true,
      vacationMode: false,
      sellerModel: 'business_seller',
      approvalStatus: 'approved',
    },
  ]);

  return { engine, superAdminOwner, customerA, customerB, maggiSeller };
}

describe('Biscuits Store Owner Access & Complete Order Flow', () => {
  it('assigns Biscuits Store to Super Admin without duplicating accounts or assigning Maggi Store', () => {
    const { engine, superAdminOwner, maggiSeller } = setupSyncedEngine();
    const state = engine.getState();

    const biscuits = state.stores.find((s) => s.id === 'biscuits-store')!;
    const maggi = state.stores.find((s) => s.id === 'maggi-store')!;
    const syncedUser = state.users[superAdminOwner.id];

    expect(biscuits.ownerId).toBe(superAdminOwner.id);
    expect(biscuits.sellerModel).toBe('founder');
    expect(maggi.ownerId).toBe(maggiSeller.id);
    expect(maggi.ownerId).not.toBe(superAdminOwner.id);
    expect(syncedUser.role).toBe('super_admin');
    expect(syncedUser.ownedStoreId).toBe('biscuits-store');
  });

  it('completes full customer order flow, enforces PIN security, and updates inventory & accounting once', () => {
    const { engine, superAdminOwner, customerA, maggiSeller } = setupSyncedEngine();
    const now = 1_770_000_000_000;

    const bourbonBefore = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    const initialPhysical = bourbonBefore.physicalStock;
    const initialReserved = bourbonBefore.reservedStock;

    // 1-3: Customer selects product, adds to bag, confirms order
    engine.addToCart(customerA.id, 'bourbon-100g', 2);
    const firstConfirm = engine.confirmOrder({
      customerId: customerA.id,
      idempotencyKey: 'idem-order-1',
      paymentMethod: 'upi_pickup',
      nowMs: now,
    });
    expect(firstConfirm.idempotentReplay).toBe(false);
    expect(firstConfirm.sellerOrders).toHaveLength(1);

    // Double-click / idempotency replay check
    const replayConfirm = engine.confirmOrder({
      customerId: customerA.id,
      idempotencyKey: 'idem-order-1',
      paymentMethod: 'upi_pickup',
      nowMs: now + 100,
    });
    expect(replayConfirm.idempotentReplay).toBe(true);
    expect(replayConfirm.parentOrderId).toBe(firstConfirm.parentOrderId);

    const so = firstConfirm.sellerOrders[0];
    expect(so.storeId).toBe('biscuits-store');
    expect(so.sellerId).toBe(superAdminOwner.id);
    expect(so.reservedUntilMs).toBe(now + 8 * 60 * 1000);

    // 4: Stock reserved for 8 minutes
    const bourbonReserved = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    expect(bourbonReserved.physicalStock).toBe(initialPhysical);
    expect(bourbonReserved.reservedStock).toBe(initialReserved + 2);

    // 6-8: Customer views 4-digit PIN; seller and unrelated users cannot read it
    const pin = engine.getCustomerPickupCode(customerA.id, so.id);
    expect(pin).toMatch(/^\d{4}$/);
    expect(() => engine.getCustomerPickupCode(superAdminOwner.id, so.id)).toThrow(
      /Unauthorized to access pickup code/i
    );
    expect(() => engine.getCustomerPickupCode(maggiSeller.id, so.id)).toThrow(
      /Unauthorized to access pickup code/i
    );

    // Unauthorized seller (Maggi owner) cannot verify Biscuits Store order
    expect(() =>
      engine.completeSellerOrder({
        sellerId: maggiSeller.id,
        sellerOrderId: so.id,
        paymentMethod: 'upi_pickup',
        pickupCode: pin,
        nowMs: now + 10_000,
      })
    ).toThrow(/Only the assigned seller/i);

    // Incorrect PIN rejected
    const wrongPin = pin === '1111' ? '2222' : '1111';
    expect(() =>
      engine.completeSellerOrder({
        sellerId: superAdminOwner.id,
        sellerOrderId: so.id,
        paymentMethod: 'upi_pickup',
        pickupCode: wrongPin,
        nowMs: now + 15_000,
      })
    ).toThrow(/Incorrect 4-digit pickup code/i);

    // 10-13: Correct PIN completes order and updates inventory & accounting once
    const completed = engine.completeSellerOrder({
      sellerId: superAdminOwner.id,
      sellerOrderId: so.id,
      paymentMethod: 'upi_pickup',
      pickupCode: pin,
      nowMs: now + 20_000,
    });
    expect(completed.sellerOrder.status).toBe('completed');
    expect(completed.paymentRecord.amountPaise).toBe(so.subtotalPaise);

    // Replay / double-completion blocked
    expect(() =>
      engine.completeSellerOrder({
        sellerId: superAdminOwner.id,
        sellerOrderId: so.id,
        paymentMethod: 'upi_pickup',
        pickupCode: pin,
        nowMs: now + 21_000,
      })
    ).toThrow(/already completed/i);

    const bourbonAfter = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    expect(bourbonAfter.physicalStock).toBe(initialPhysical - 2);
    expect(bourbonAfter.reservedStock).toBe(initialReserved);

    const { summary } = engine.getAccountingSummary({
      sellerId: superAdminOwner.id,
      storeId: 'biscuits-store',
      preset: 'all_time',
      nowMs: now + 30_000,
    });
    expect(summary.upiCollectedPaise).toBe(so.subtotalPaise);
    expect(summary.netRevenuePaise).toBe(so.subtotalPaise);
    if (summary.grossProfitPaise !== null) {
      expect(summary.grossProfitPaise).toBeGreaterThan(0);
    }
    expect(summary.availableInventoryValuePaise).toBeGreaterThanOrEqual(0);

    const { portfolio } = engine.getBusinessPortfolio({
      sellerId: superAdminOwner.id,
      storeId: 'biscuits-store',
      nowMs: now + 30_000,
    });
    expect(portfolio.recordedUpiBalancePaise).toBe(so.subtotalPaise);
    expect(portfolio.currentPortfolioValuePaise).toBeGreaterThanOrEqual(so.subtotalPaise);

    // Leaderboard updated for opt-in buyer
    const lbEvents = engine.getState().leaderboardEvents;
    expect(lbEvents.some((e) => e.actorId === customerA.id && e.eventType === 'buyer_checkout')).toBe(
      true
    );
  });

  it('rejects PINs from another order, locks after 5 wrong attempts, and handles expiry/cancellation cleanly', () => {
    const { engine, superAdminOwner, customerA, customerB } = setupSyncedEngine();
    const now = 1_770_000_000_000;

    // Order 1 (customer A)
    engine.addToCart(customerA.id, 'bourbon-100g', 1);
    const o1 = engine.confirmOrder({
      customerId: customerA.id,
      idempotencyKey: 'idem-multi-1',
      paymentMethod: 'cash',
      nowMs: now,
    }).sellerOrders[0];

    // Order 2 (customer B, simultaneous)
    engine.addToCart(customerB.id, 'oreo-125g', 1);
    const o2 = engine.confirmOrder({
      customerId: customerB.id,
      idempotencyKey: 'idem-multi-2',
      paymentMethod: 'upi_pickup',
      nowMs: now + 500,
    }).sellerOrders[0];

    const pin1 = engine.getCustomerPickupCode(customerA.id, o1.id);
    const pin2 = engine.getCustomerPickupCode(customerB.id, o2.id);

    // Wrong-order PIN rejected (if pin1 happens to equal pin2, force mismatch)
    const crossPin = pin2 === pin1 ? (pin1 === '1111' ? '2222' : '1111') : pin2;
    for (let i = 0; i < 5; i++) {
      expect(() =>
        engine.completeSellerOrder({
          sellerId: superAdminOwner.id,
          sellerOrderId: o1.id,
          paymentMethod: 'cash',
          pickupCode: crossPin,
          nowMs: now + 1000 + i * 100,
        })
      ).toThrow(/Incorrect 4-digit pickup code/i);
    }

    // 6th attempt is rate-limited / locked even with correct PIN
    expect(() =>
      engine.completeSellerOrder({
        sellerId: superAdminOwner.id,
        sellerOrderId: o1.id,
        paymentMethod: 'cash',
        pickupCode: pin1,
        nowMs: now + 2000,
      })
    ).toThrow(/Locked for 15 minutes/i);

    // Expiry releases reserved stock without recording revenue
    expect(() =>
      engine.completeSellerOrder({
        sellerId: superAdminOwner.id,
        sellerOrderId: o2.id,
        paymentMethod: 'upi_pickup',
        pickupCode: pin2,
        nowMs: now + 9 * 60 * 1000,
      })
    ).toThrow(/Reservation expired/i);

    const oreoAfterExpiry = engine.getState().products.find((p) => p.id === 'oreo-125g')!;
    expect(oreoAfterExpiry.reservedStock).toBe(0);

    // Cancel o1 (or verify no revenue recorded for expired/cancelled)
    const { summary } = engine.getAccountingSummary({
      sellerId: superAdminOwner.id,
      storeId: 'biscuits-store',
      preset: 'all_time',
      nowMs: now + 10 * 60 * 1000,
    });
    expect(summary.netRevenuePaise).toBe(0);
    expect(engine.getState().leaderboardEvents).toHaveLength(0);
  });

  it('rejects orders when stock is insufficient and does not record leaderboard events on cancel', () => {
    const { engine, customerA, customerB } = setupSyncedEngine();
    const now = 1_770_000_000_000;

    const bourbon = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    const avail = bourbon.physicalStock - bourbon.reservedStock;

    // Customer A and Customer B both add all available stock; A confirms first -> B hits insufficient stock
    engine.addToCart(customerA.id, 'bourbon-100g', avail);
    engine.addToCart(customerB.id, 'bourbon-100g', avail);
    const so = engine.confirmOrder({
      customerId: customerA.id,
      idempotencyKey: 'idem-cancel-1',
      paymentMethod: 'cash',
      nowMs: now,
    }).sellerOrders[0];

    expect(() =>
      engine.confirmOrder({
        customerId: customerB.id,
        idempotencyKey: 'idem-insufficient-2',
        paymentMethod: 'cash',
        nowMs: now + 100,
      })
    ).toThrow(/Insufficient available stock/i);

    engine.cancelSellerOrder({ actorId: customerA.id, sellerOrderId: so.id, nowMs: now + 5000 });
    expect(engine.getState().leaderboardEvents).toHaveLength(0);
    const bourbonAfterCancel = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    expect(bourbonAfterCancel.reservedStock).toBe(0);
  });

  it('rejects missing verification record and invalid PIN formats while persisting attempt counts', () => {
    const { engine, superAdminOwner, customerA } = setupSyncedEngine();
    const now = 1_770_000_000_000;

    engine.addToCart(customerA.id, 'bourbon-100g', 1);
    const so = engine.confirmOrder({
      customerId: customerA.id,
      idempotencyKey: 'idem-missing-pv',
      paymentMethod: 'cash',
      nowMs: now,
    }).sellerOrders[0];

    // Wrong format PIN still increments attempt count
    expect(() =>
      engine.completeSellerOrder({
        sellerId: superAdminOwner.id,
        sellerOrderId: so.id,
        paymentMethod: 'cash',
        pickupCode: 'abc',
        nowMs: now + 1000,
      })
    ).toThrow(/Incorrect 4-digit pickup code/i);
    expect(engine.getState().pickupVerifications[so.id].attemptCount).toBe(1);

    // Missing verification record is explicitly rejected
    delete engine.getState().pickupVerifications[so.id];
    expect(() =>
      engine.completeSellerOrder({
        sellerId: superAdminOwner.id,
        sellerOrderId: so.id,
        paymentMethod: 'cash',
        pickupCode: '1234',
        nowMs: now + 2000,
      })
    ).toThrow(/Pickup code already consumed/i);
  });
});
