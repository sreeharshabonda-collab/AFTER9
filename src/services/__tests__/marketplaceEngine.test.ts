import { describe, expect, it } from 'vitest';
import { DEMO_USERS, getAvailableStock } from '../../data/mockData';
import {
  MarketplaceEngine,
  MarketplaceState,
  createInitialMarketplaceState,
} from '../marketplaceEngine';

describe('Phase 3 MarketplaceEngine — Atomic Inventory, Orders & Security', () => {
  it('1. Successful single-store order: bag does not reserve, confirm reserves 8m, seller completion deducts physical stock', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 2);
    const bourbonBeforeConfirm = engine
      .getState()
      .products.find((p) => p.id === 'bourbon-100g')!;
    expect(bourbonBeforeConfirm.reservedStock).toBe(0);
    expect(bourbonBeforeConfirm.physicalStock).toBe(12);

    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-single-1',
      paymentMethod: 'upi_pickup',
      nowMs: t0,
    });

    expect(sellerOrders).toHaveLength(1);
    const so = sellerOrders[0];
    expect(so.subtotalPaise).toBe(5000);
    expect(so.buyerFeePaise).toBe(0);
    expect(so.reservedUntilMs).toBe(t0 + 8 * 60 * 1000);
    expect(bourbonBeforeConfirm.reservedStock).toBe(2);
    expect(getAvailableStock(bourbonBeforeConfirm)).toBe(10);

    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, so.id);
    expect(code).toMatch(/^\d{4}$/);

    const { paymentRecord } = engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      sellerOrderId: so.id,
      paymentMethod: 'cash',
      pickupCode: code,
      nowMs: t0 + 120_000,
    });

    expect(paymentRecord.amountPaise).toBe(5000);
    expect(paymentRecord.paymentMethod).toBe('cash');
    expect(bourbonBeforeConfirm.physicalStock).toBe(10);
    expect(bourbonBeforeConfirm.reservedStock).toBe(0);
    expect(getAvailableStock(bourbonBeforeConfirm)).toBe(10);
  });

  it('2. Successful multi-store order creates independent seller orders with separate codes & statuses', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    engine.addToCart(DEMO_USERS.buyer.id, 'oreo-125g', 1); // Biscuits Store
    engine.addToCart(DEMO_USERS.buyer.id, 'maggi-single', 2); // Maggi Store

    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-multi-1',
      paymentMethod: 'cash',
      nowMs: t0,
    });

    expect(sellerOrders).toHaveLength(2);
    const biscuitsOrder = sellerOrders.find((o) => o.storeId === 'biscuits-store')!;
    const maggiOrder = sellerOrders.find((o) => o.storeId === 'maggi-store')!;
    expect(biscuitsOrder.roomNumber).toBe('Room 130');
    expect(maggiOrder.roomNumber).toBe('Room 527');

    // Completing Biscuits order must NOT complete Maggi order
    const biscuitsCode = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, biscuitsOrder.id);
    engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      sellerOrderId: biscuitsOrder.id,
      paymentMethod: 'cash',
      pickupCode: biscuitsCode,
      nowMs: t0 + 30_000,
    });

    expect(biscuitsOrder.status).toBe('completed');
    expect(maggiOrder.status).toBe('reserved');
  });

  it('3. Two customers ordering the last available product simultaneously: prevents overselling', () => {
    const state = createInitialMarketplaceState();
    const maggi6 = state.products.find((p) => p.id === 'maggi-6-pack')!;
    maggi6.physicalStock = 1;
    maggi6.reservedStock = 0;

    const engine = new MarketplaceEngine(state);
    engine.addToCart(DEMO_USERS.buyer.id, 'maggi-6-pack', 1);
    engine.addToCart(DEMO_USERS.buyer2.id, 'maggi-6-pack', 1);

    engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-race-1',
      paymentMethod: 'upi_pickup',
    });

    expect(() =>
      engine.confirmOrder({
        customerId: DEMO_USERS.buyer2.id,
        idempotencyKey: 'idem-race-2',
        paymentMethod: 'upi_pickup',
      })
    ).toThrow(/Insufficient available stock/);

    expect(maggi6.reservedStock).toBe(1);
    expect(getAvailableStock(maggi6)).toBe(0);
  });

  it('4. 7th-minute reminder & 8-minute expiry work even after browser close/reopen (lazy tick)', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    engine.addToCart(DEMO_USERS.buyer.id, 'dark-fantasy-80g', 2);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-exp-1',
      paymentMethod: 'cash',
      nowMs: t0,
    });
    const so = sellerOrders[0];

    // At 7m 10s (50s remaining), 7th-minute reminder triggers
    const tick7m = engine.runMaintenanceTick(t0 + 7 * 60 * 1000 + 10_000);
    expect(tick7m.remindedIds).toContain(so.id);
    expect(tick7m.expiredIds).toHaveLength(0);

    // Simulate closing browser & reopening after 8m 5s
    const serialized = JSON.parse(JSON.stringify(engine.getState())) as MarketplaceState;
    const reopened = new MarketplaceEngine(serialized);
    const tick8m = reopened.runMaintenanceTick(t0 + 8 * 60 * 1000 + 5_000);
    expect(tick8m.expiredIds).toContain(so.id);

    const df = reopened.getState().products.find((p) => p.id === 'dark-fantasy-80g')!;
    expect(df.reservedStock).toBe(0);
    expect(df.physicalStock).toBe(10);
    expect(reopened.getState().sellerOrders[0].status).toBe('expired');
  });

  it('5. Cancellation releases reserved stock without deducting physical stock or recording revenue', () => {
    const engine = new MarketplaceEngine();
    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 3);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-cancel-1',
      paymentMethod: 'cash',
    });

    const cancelled = engine.cancelSellerOrder({
      actorId: DEMO_USERS.buyer.id,
      sellerOrderId: sellerOrders[0].id,
    });

    expect(cancelled.status).toBe('cancelled');
    const bourbon = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    expect(bourbon.physicalStock).toBe(12);
    expect(bourbon.reservedStock).toBe(0);
    expect(engine.getState().paymentRecords).toHaveLength(0);
  });

  it('6. Incorrect pickup code is rate-limited after 5 failed attempts', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;
    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 1);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-rate-1',
      paymentMethod: 'cash',
      nowMs: t0,
    });
    const so = sellerOrders[0];
    const realCode = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, so.id);
    const wrongCode = realCode === '0000' ? '9999' : '0000';

    for (let i = 0; i < 5; i++) {
      expect(() =>
        engine.completeSellerOrder({
          sellerId: DEMO_USERS.sellerBiscuits.id,
          sellerOrderId: so.id,
          paymentMethod: 'cash',
          pickupCode: wrongCode,
          nowMs: t0 + 10_000 + i * 1000,
        })
      ).toThrow(/Incorrect 4-digit pickup code/);
    }

    // 6th attempt even with real code is locked for 15 minutes
    expect(() =>
      engine.completeSellerOrder({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        sellerOrderId: so.id,
        paymentMethod: 'cash',
        pickupCode: realCode,
        nowMs: t0 + 20_000,
      })
    ).toThrow(/Too many incorrect pickup code attempts/);
  });

  it('7. Duplicate pickup code usage (replay) is rejected', () => {
    const engine = new MarketplaceEngine();
    engine.addToCart(DEMO_USERS.buyer.id, 'maggi-single', 1);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-replay-1',
      paymentMethod: 'upi_pickup',
    });
    const so = sellerOrders[0];
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, so.id);

    engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerMaggi.id,
      sellerOrderId: so.id,
      paymentMethod: 'upi_pickup',
      pickupCode: code,
    });

    expect(() =>
      engine.completeSellerOrder({
        sellerId: DEMO_USERS.sellerMaggi.id,
        sellerOrderId: so.id,
        paymentMethod: 'upi_pickup',
        pickupCode: code,
      })
    ).toThrow(/code replay blocked/);
  });

  it('8. Double-clicking order confirmation with same idempotency key does not duplicate order or stock lock', () => {
    const engine = new MarketplaceEngine();
    engine.addToCart(DEMO_USERS.buyer.id, 'oreo-125g', 2);

    const first = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-double-click',
      paymentMethod: 'cash',
    });
    const second = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-double-click',
      paymentMethod: 'cash',
    });

    expect(first.idempotentReplay).toBe(false);
    expect(second.idempotentReplay).toBe(true);
    expect(second.parentOrderId).toBe(first.parentOrderId);

    const oreo = engine.getState().products.find((p) => p.id === 'oreo-125g')!;
    expect(oreo.reservedStock).toBe(2);
  });

  it('9. Concurrent expiry and completion resolves atomically in favor of expiry past 8m', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;
    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 1);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-concurrent-exp',
      paymentMethod: 'cash',
      nowMs: t0,
    });
    const so = sellerOrders[0];
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, so.id);

    expect(() =>
      engine.completeSellerOrder({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        sellerOrderId: so.id,
        paymentMethod: 'cash',
        pickupCode: code,
        nowMs: t0 + 8 * 60 * 1000 + 1,
      })
    ).toThrow(/Reservation expired/);

    expect(so.status).toBe('expired');
  });

  it('10. RBAC & Unauthorized access: blocks buyer price tampering, buyer self-completion, cross-customer code access & unverified checkout', () => {
    const engine = new MarketplaceEngine();
    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 1);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-rbac-1',
      paymentMethod: 'cash',
    });
    const so = sellerOrders[0];
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, so.id);

    // Customer cannot modify prices
    expect(() =>
      engine.updateProductPriceAsActor(DEMO_USERS.buyer.id, 'bourbon-100g', 100)
    ).toThrow(/Unauthorized/);

    // Customer cannot complete their own order as seller
    expect(() =>
      engine.completeSellerOrder({
        sellerId: DEMO_USERS.buyer.id,
        sellerOrderId: so.id,
        paymentMethod: 'cash',
        pickupCode: code,
      })
    ).toThrow(/Only the assigned seller/);

    // Other seller (Maggi) cannot complete Biscuits Store order
    expect(() =>
      engine.completeSellerOrder({
        sellerId: DEMO_USERS.sellerMaggi.id,
        sellerOrderId: so.id,
        paymentMethod: 'cash',
        pickupCode: code,
      })
    ).toThrow(/Only the assigned seller/);

    // Second customer cannot read first customer's pickup code or orders
    expect(() => engine.getCustomerPickupCode(DEMO_USERS.buyer2.id, so.id)).toThrow(
      /Unauthorized/
    );
    expect(engine.getOrdersForActor(DEMO_USERS.buyer2.id)).toHaveLength(0);

    // Unverified student cannot confirm an order
    engine.setCustomerVerified(DEMO_USERS.buyer2.id, false);
    engine.addToCart(DEMO_USERS.buyer2.id, 'maggi-single', 1);
    expect(() =>
      engine.confirmOrder({
        customerId: DEMO_USERS.buyer2.id,
        idempotencyKey: 'idem-unverified',
        paymentMethod: 'cash',
      })
    ).toThrow(/verified student account required/i);
  });
});
