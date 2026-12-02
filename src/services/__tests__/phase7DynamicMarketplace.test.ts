import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../../data/mockData';
import { MarketplaceEngine } from '../marketplaceEngine';

describe('Phase 7 — Dynamic Marketplace, OAuth Auto-Registration, Profile Security & AK Champions', () => {
  it('1. Google OAuth auto-registers approved customer profile and updateOwnProfile only edits safe fields', () => {
    const engine = new MarketplaceEngine();
    const { user, isNew } = engine.authenticateGoogleUser({
      authUserId: 'google-uid-101',
      email: 'arjun.campus@college.edu',
      displayName: 'Arjun',
      avatarUrl: 'https://example.com/avatar.png',
    });
    expect(isNew).toBe(true);
    expect(user.role).toBe('student_buyer');
    expect(user.registrationStatus).toBe('approved');
    expect(user.studentVerified).toBe(true);

    // Second login returns same profile without duplicating
    const second = engine.authenticateGoogleUser({
      authUserId: 'google-uid-101',
      email: 'arjun.campus@college.edu',
      displayName: 'Arjun',
    });
    expect(second.isNew).toBe(false);
    expect(second.user.id).toBe(user.id);

    const updated = engine.updateOwnProfile({
      userId: user.id,
      displayName: 'Arjun K',
      hostelBlock: 'Block C',
      leaderboardOptIn: true,
      leaderboardAlias: 'AK-Legend',
    });
    expect(updated.displayName).toBe('Arjun K');
    expect(updated.leaderboardAlias).toBe('AK-Legend');
    expect(updated.role).toBe('student_buyer');
  });

  it('2. One-Time Seller < ₹500 auto-publishes; >= ₹500 and threshold-bypass edits/offers require Super Admin approval', () => {
    const engine = new MarketplaceEngine();
    const under500 = engine.createCasualListing({
      sellerId: DEMO_USERS.buyer.id,
      title: 'USB-C Cable',
      description: 'Braided 1m',
      condition: 'like_new',
      defectDisclosure: 'None',
      pricingMode: 'negotiable',
      pricePaise: 45000, // ₹450
      pickupZone: 'Main Library',
    });
    expect(under500.approvalStatus).toBe('approved');

    // Raising price to >= ₹500 triggers Super Admin approval
    engine.updateCasualListing({
      sellerId: DEMO_USERS.buyer.id,
      listingId: under500.id,
      pricePaise: 55000, // ₹550
    });
    expect(under500.approvalStatus).toBe('pending');

    // Super Admin approves
    engine.reviewCasualListing({
      adminId: DEMO_USERS.admin.id,
      listingId: under500.id,
      decision: 'approved',
    });
    expect(under500.approvalStatus).toBe('approved');
  });

  it('3. Retail Seller independent CRUD is scoped to Super Admin-assigned categories & records price history', () => {
    const engine = new MarketplaceEngine();

    // Biscuits store only has 'biscuits' assigned initially -> 'noodles' is blocked
    expect(() =>
      engine.upsertSellerProduct({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        storeId: 'biscuits-store',
        name: 'Cup Noodles',
        description: 'Hot',
        category: 'noodles',
        packInfo: '70g',
        pricePaise: 4000,
        lowStockThreshold: 2,
        isActive: true,
        imageSrc: '/assets/bourbon-100g.jpg',
      })
    ).toThrow(/Unauthorized category/);

    // Super Admin creates 'beverages' and assigns it to biscuits-store
    const bev = engine.createCategory({ adminId: DEMO_USERS.admin.id, name: 'Beverages' });
    engine.assignCategoryToStore(DEMO_USERS.admin.id, 'biscuits-store', bev.id);

    // Now Retail Seller publishes immediately without admin approval
    const prod = engine.upsertSellerProduct({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      name: 'Cold Coffee',
      description: 'Chilled',
      category: 'beverages',
      packInfo: '200ml',
      pricePaise: 4000,
      lowStockThreshold: 2,
      isActive: true,
      imageSrc: '/assets/bourbon-100g.jpg',
    });
    expect(prod.approvalStatus).toBe('approved');

    // Edit price -> updates immediately & logs price history
    engine.upsertSellerProduct({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: prod.id,
      name: 'Cold Coffee',
      description: 'Chilled',
      category: 'beverages',
      packInfo: '200ml',
      pricePaise: 4500,
      lowStockThreshold: 2,
      isActive: true,
      imageSrc: '/assets/bourbon-100g.jpg',
    });
    expect(prod.pricePaise).toBe(4500);
    expect(engine.getState().productPriceHistory.some((h) => h.productId === prod.id && h.newPricePaise === 4500)).toBe(true);

    // Archive and restore
    engine.archiveSellerProduct(DEMO_USERS.sellerBiscuits.id, 'biscuits-store', prod.id);
    expect(prod.isArchived).toBe(true);
    engine.restoreSellerProduct(DEMO_USERS.sellerBiscuits.id, 'biscuits-store', prod.id);
    expect(prod.isArchived).toBe(false);
  });

  it('4. AK Champions leaderboard counts completed orders, skips self-purchases, respects privacy & refunds', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 2);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-lb-1',
      paymentMethod: 'cash',
      nowMs: t0,
    });
    const so = sellerOrders[0];
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, so.id);
    engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      sellerOrderId: so.id,
      paymentMethod: 'cash',
      pickupCode: code,
      nowMs: t0 + 1000,
    });

    // Self-purchase by sellerBiscuits should NOT count on leaderboard
    engine.addToCart(DEMO_USERS.sellerBiscuits.id, 'bourbon-100g', 1);
    const selfRes = engine.confirmOrder({
      customerId: DEMO_USERS.sellerBiscuits.id,
      idempotencyKey: 'idem-lb-self',
      paymentMethod: 'cash',
      nowMs: t0 + 2000,
    });
    const selfCode = engine.getCustomerPickupCode(DEMO_USERS.sellerBiscuits.id, selfRes.sellerOrders[0].id);
    engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      sellerOrderId: selfRes.sellerOrders[0].id,
      paymentMethod: 'cash',
      pickupCode: selfCode,
      nowMs: t0 + 3000,
    });

    const lb = engine.getLeaderboard({ period: 'weekly', nowMs: t0 + 4000 });
    expect(lb.topBuyers).toHaveLength(1);
    expect(lb.topBuyers[0].userId).toBe(DEMO_USERS.buyer.id);
    expect(lb.topRetailSellers[0].score).toBe(1);
    expect(lb.popularProducts[0].unitsSold).toBe(2);

    // Privacy opt-out hides user from leaderboard
    engine.updateOwnProfile({ userId: DEMO_USERS.buyer.id, leaderboardOptIn: false });
    const lbOptOut = engine.getLeaderboard({ period: 'weekly', nowMs: t0 + 5000 });
    expect(lbOptOut.topBuyers).toHaveLength(0);

    // Refund excludes the order's leaderboard events
    engine.updateOwnProfile({ userId: DEMO_USERS.buyer.id, leaderboardOptIn: true });
    engine.recordSaleRefund({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      sellerOrderId: so.id,
      paymentMethod: 'cash',
      reason: 'Damaged pack',
      restockReturned: true,
      nowMs: t0 + 6000,
    });
    const lbAfterRefund = engine.getLeaderboard({ period: 'weekly', nowMs: t0 + 7000 });
    expect(lbAfterRefund.topBuyers).toHaveLength(0);
    expect(lbAfterRefund.topRetailSellers).toHaveLength(0);
  });
});
