import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../../data/mockData';
import { MarketplaceEngine } from '../marketplaceEngine';

describe('Phase 8 — Website-Only Security, Thresholds & In-Website Notifications Regression', () => {
  it('1. Suspended users are blocked from checkout, resale listing creation, and profile edits', () => {
    const engine = new MarketplaceEngine();
    engine.suspendUser(DEMO_USERS.admin.id, DEMO_USERS.buyer.id, 'Abuse check');

    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 1);
    expect(() =>
      engine.confirmOrder({
        customerId: DEMO_USERS.buyer.id,
        idempotencyKey: 'idem-p8-susp',
        paymentMethod: 'cash',
      })
    ).toThrow(/unverified or suspended/i);

    expect(() =>
      engine.createCasualListing({
        sellerId: DEMO_USERS.buyer.id,
        title: 'Keyboard',
        description: 'Mechanical',
        condition: 'good',
        defectDisclosure: 'None',
        pricingMode: 'fixed',
        pricePaise: 30000,
        pickupZone: 'Hostel Gate',
      })
    ).toThrow(/Active authenticated customer account required/);

    expect(() =>
      engine.updateOwnProfile({
        userId: DEMO_USERS.buyer.id,
        displayName: 'Hacked Name',
      })
    ).toThrow(/Suspended accounts cannot update profile/);
  });

  it('2. Negotiated offers >= ₹500 on < ₹500 auto-published listings require Super Admin approval', () => {
    const engine = new MarketplaceEngine();
    const listing = engine.createCasualListing({
      sellerId: DEMO_USERS.buyer.id,
      title: 'Desk Stand',
      description: 'Metal stand',
      condition: 'like_new',
      defectDisclosure: 'None',
      pricingMode: 'negotiable',
      pricePaise: 45000,
      pickupZone: 'Library Porch',
    });
    expect(listing.approvalStatus).toBe('approved');

    const offer = engine.makeCasualOffer({
      buyerId: DEMO_USERS.buyer2.id,
      listingId: listing.id,
      offeredPaise: 52000, // >= ₹500
    });

    expect(() =>
      engine.respondCasualOffer({
        sellerId: DEMO_USERS.buyer.id,
        offerId: offer.id,
        decision: 'accepted',
      })
    ).toThrow(/Super Admin approval before completion/);

    expect(listing.approvalStatus).toBe('pending');
  });

  it('3. 7-minute reminder and 8-minute expiry generate in-website notifications and restore stock', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    engine.addToCart(DEMO_USERS.buyer.id, 'maggi-single', 2);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-p8-notif',
      paymentMethod: 'upi_pickup',
      nowMs: t0,
    });

    const prodBefore = engine.getState().products.find((p) => p.id === 'maggi-single')!;
    expect(prodBefore.reservedStock).toBe(2);

    // At 7m 10s -> 1-minute reminder notification
    const tick7 = engine.runMaintenanceTick(t0 + 7 * 60 * 1000 + 10_000);
    expect(tick7.remindedIds).toContain(sellerOrders[0].id);

    // At 8m 10s -> expiry notification & stock released
    const tick8 = engine.runMaintenanceTick(t0 + 8 * 60 * 1000 + 10_000);
    expect(tick8.expiredIds).toContain(sellerOrders[0].id);
    expect(prodBefore.reservedStock).toBe(0);

    const notifs = engine.getState().notifications.filter((n) => n.userId === DEMO_USERS.buyer.id);
    expect(notifs.some((n) => n.kind === 'pickup_reminder_7m')).toBe(true);
    expect(notifs.some((n) => n.kind === 'order_expired')).toBe(true);
  });

  it('4. Cross-store isolation and zero buyer fees are strictly enforced', () => {
    const engine = new MarketplaceEngine();

    // Maggi seller cannot modify Biscuits store product
    expect(() =>
      engine.upsertSellerProduct({
        sellerId: DEMO_USERS.sellerMaggi.id,
        storeId: 'biscuits-store',
        productId: 'bourbon-100g',
        name: 'Tampered',
        description: 'Tampered',
        category: 'biscuits',
        packInfo: '100g',
        pricePaise: 100,
        lowStockThreshold: 1,
        isActive: true,
        imageSrc: '/assets/bourbon-100g.jpg',
      })
    ).toThrow(/Unauthorized/);

    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 2);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-p8-fee',
      paymentMethod: 'cash',
    });
    expect(sellerOrders[0].subtotalPaise).toBe(5000);
    expect(sellerOrders[0].buyerFeePaise).toBe(0);
  });

  it('5. purgeDemoUsersForLiveMode removes demo users while preserving real admin, stores, products & inventory', () => {
    const engine = new MarketplaceEngine();
    const { user: realAdmin } = engine.authenticateGoogleUser({
      authUserId: 'real-owner-uuid-1',
      email: 'owner@gmail.com',
      displayName: 'Real Owner',
    });
    realAdmin.role = 'super_admin';

    const removed = engine.purgeDemoUsersForLiveMode();
    expect(removed).toBeGreaterThanOrEqual(5);

    const state = engine.getState();
    expect(Object.keys(state.users)).toEqual(['real-owner-uuid-1']);
    expect(state.stores.some((s) => s.id === 'biscuits-store')).toBe(true);
    expect(state.stores.some((s) => s.id === 'maggi-store')).toBe(true);
    expect(state.products.length).toBeGreaterThanOrEqual(5);
    expect(state.inventoryBatches.length).toBeGreaterThanOrEqual(5);
  });
});
