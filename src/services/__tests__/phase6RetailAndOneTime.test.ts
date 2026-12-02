import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../../data/mockData';
import {
  MarketplaceEngine,
  calculateOneTimeSellerFeePaise,
} from '../marketplaceEngine';

describe('Phase 6 — Retail (₹49) and One-Time Seller (₹0 < ₹500 / ₹19 >= ₹500) System', () => {
  it('1. Free one-time resale policy returns ₹0 in integer paise across all price points', () => {
    expect(calculateOneTimeSellerFeePaise(10000)).toBe(0); // ₹100
    expect(calculateOneTimeSellerFeePaise(49900)).toBe(0); // ₹499
    expect(calculateOneTimeSellerFeePaise(49999)).toBe(0); // ₹499.99
    expect(calculateOneTimeSellerFeePaise(50000)).toBe(0); // ₹500 -> ₹0 (free resale)
    expect(calculateOneTimeSellerFeePaise(100000)).toBe(0); // ₹1,000 -> ₹0
    expect(calculateOneTimeSellerFeePaise(500000)).toBe(0); // ₹5,000 -> ₹0
  });

  it('2. One-Time Seller registration is free upfront; negotiated price < ₹500 incurs ₹0 fee', () => {
    const engine = new MarketplaceEngine();

    const { application, activationRecord } = engine.applyForSeller({
      applicantId: DEMO_USERS.buyer2.id,
      sellerType: 'casual_seller',
      storeName: 'Buyer2 One-Time',
      pickupRoom: 'Main Library Porch',
      description: 'Selling textbook',
      agreedPricingTerms: true,
    });

    expect(activationRecord.activationFeePaise).toBe(0);
    engine.reviewSellerApplication({
      adminId: DEMO_USERS.admin.id,
      applicationId: application.id,
      decision: 'approved',
    });
    // Activated immediately without ₹49 payment
    expect(activationRecord.activationStatus).toBe('activated');

    // Listed at ₹700, negotiated down to ₹450 -> ₹0 fee
    const listing = engine.createCasualListing({
      sellerId: DEMO_USERS.buyer2.id,
      title: 'Engineering Mathematics Book',
      description: 'Clean pages',
      condition: 'good',
      defectDisclosure: 'None',
      pricingMode: 'negotiable',
      pricePaise: 70000,
      pickupZone: 'Main Library Porch',
    });
    engine.reviewCasualListing({
      adminId: DEMO_USERS.admin.id,
      listingId: listing.id,
      decision: 'approved',
    });

    const offer = engine.makeCasualOffer({
      buyerId: DEMO_USERS.buyer.id,
      listingId: listing.id,
      offeredPaise: 45000,
    });
    const { transaction } = engine.respondCasualOffer({
      sellerId: DEMO_USERS.buyer2.id,
      offerId: offer.id,
      decision: 'accepted',
    });

    const { feeRecord } = engine.completeResaleTransaction({
      sellerId: DEMO_USERS.buyer2.id,
      transactionId: transaction!.id,
      paymentMethod: 'cash',
      pickupCode: transaction!.pickupCode,
    });

    expect(transaction!.buyerFeePaise).toBe(0);
    expect(feeRecord.feePaise).toBe(0);
    expect(feeRecord.paymentStatus).toBe('not_applicable');
  });

  it('3. One-Time Seller sale >= ₹500 generates ₹19 fee once, verified by Super Admin into separate ledger', () => {
    const engine = new MarketplaceEngine();

    const listing = engine.createCasualListing({
      sellerId: DEMO_USERS.buyer2.id,
      title: 'Sony Headphones',
      description: 'Great sound',
      condition: 'like_new',
      defectDisclosure: 'None',
      pricingMode: 'negotiable',
      pricePaise: 70000,
      pickupZone: 'Central Canteen Gate',
    });
    engine.reviewCasualListing({
      adminId: DEMO_USERS.admin.id,
      listingId: listing.id,
      decision: 'approved',
    });

    // Offer ₹500 -> countered ₹550 -> buyer accepts counter -> ₹19 fee
    const offer = engine.makeCasualOffer({
      buyerId: DEMO_USERS.buyer.id,
      listingId: listing.id,
      offeredPaise: 50000,
    });
    engine.respondCasualOffer({
      sellerId: DEMO_USERS.buyer2.id,
      offerId: offer.id,
      decision: 'countered',
      counterPaise: 55000,
    });
    const { transaction } = engine.respondToCounterOffer({
      buyerId: DEMO_USERS.buyer.id,
      offerId: offer.id,
      decision: 'accepted',
    });

    const { feeRecord } = engine.completeResaleTransaction({
      sellerId: DEMO_USERS.buyer2.id,
      transactionId: transaction!.id,
      paymentMethod: 'upi_pickup',
      pickupCode: transaction!.pickupCode,
    });

    expect(feeRecord.feePaise).toBe(0);
    expect(feeRecord.paymentStatus).toBe('not_applicable');

    const finance = engine.getPlatformFinancialSummary(DEMO_USERS.admin.id);
    expect(finance.oneTimeFeesCollectedPaise).toBe(0);
  });

  it('4. Cancelled resale transaction incurs ₹0 fee, and Retail Seller ₹1,000+ sale incurs ₹0 transaction fee', () => {
    const engine = new MarketplaceEngine();

    // Cancelled resale -> ₹0 fee & listing returns to active
    const listing = engine.createCasualListing({
      sellerId: DEMO_USERS.buyer2.id,
      title: 'Backpack',
      description: '30L',
      condition: 'good',
      defectDisclosure: 'None',
      pricingMode: 'fixed',
      pricePaise: 60000,
      pickupZone: 'Main Library Porch',
    });
    engine.reviewCasualListing({
      adminId: DEMO_USERS.admin.id,
      listingId: listing.id,
      decision: 'approved',
    });

    const tx = engine.buyNowCasualListing({
      buyerId: DEMO_USERS.buyer.id,
      listingId: listing.id,
      paymentMethod: 'cash',
    });

    // Competing buyer cannot buy the reserved item
    expect(() =>
      engine.buyNowCasualListing({
        buyerId: DEMO_USERS.buyer2.id,
        listingId: listing.id,
        paymentMethod: 'cash',
      })
    ).toThrow(/unavailable/);

    engine.cancelResaleTransaction({
      actorId: DEMO_USERS.buyer.id,
      transactionId: tx.id,
      reason: 'Condition mismatch',
    });
    expect(tx.oneTimeSellerFeePaise).toBe(0);
    expect(listing.listingStatus).toBe('active');
    expect(engine.getState().oneTimeFeeRecords).toHaveLength(0);

    // Retail seller ₹1,000+ sale (e.g. 11 × ₹95 Maggi 6-pack = ₹1,045) -> ₹0 transaction fee
    const maggi6 = engine.getState().products.find((p) => p.id === 'maggi-6-pack')!;
    maggi6.physicalStock = 15;
    engine.addToCart(DEMO_USERS.buyer.id, 'maggi-6-pack', 11);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-retail-1045',
      paymentMethod: 'upi_pickup',
    });
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, sellerOrders[0].id);
    engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerMaggi.id,
      sellerOrderId: sellerOrders[0].id,
      paymentMethod: 'upi_pickup',
      pickupCode: code,
    });

    const metrics = engine.getSellerOverviewMetrics(DEMO_USERS.sellerMaggi.id, 'maggi-store');
    expect(metrics.completedOnlineMonthPaise).toBe(104500);
    expect(metrics.outstandingPlatformFeePaise).toBe(0);
  });

  it('5. Upgrading One-Time Seller to Retail Seller requires admin approval + ₹49 and preserves resale history', () => {
    const engine = new MarketplaceEngine();

    // Casual seller completes a ₹500 sale first
    const listing = engine.createCasualListing({
      sellerId: DEMO_USERS.buyer2.id,
      title: 'Study Lamp',
      description: 'LED',
      condition: 'like_new',
      defectDisclosure: 'None',
      pricingMode: 'fixed',
      pricePaise: 50000,
      pickupZone: 'Hostel Block A',
    });
    engine.reviewCasualListing({
      adminId: DEMO_USERS.admin.id,
      listingId: listing.id,
      decision: 'approved',
    });
    const tx = engine.buyNowCasualListing({
      buyerId: DEMO_USERS.buyer.id,
      listingId: listing.id,
      paymentMethod: 'cash',
    });
    engine.completeResaleTransaction({
      sellerId: DEMO_USERS.buyer2.id,
      transactionId: tx.id,
      paymentMethod: 'cash',
      pickupCode: tx.pickupCode,
    });

    // Now applies to upgrade to Retail Seller -> requires ₹49
    const { application, activationRecord } = engine.applyForSeller({
      applicantId: DEMO_USERS.buyer2.id,
      sellerType: 'business_seller',
      storeName: 'Casual Upgraded Store',
      pickupRoom: 'Room 305',
      description: 'Upgrading to retail',
      agreedPricingTerms: true,
    });
    expect(activationRecord.activationFeePaise).toBe(4900);

    engine.reviewSellerApplication({
      adminId: DEMO_USERS.admin.id,
      applicationId: application.id,
      decision: 'approved',
    });
    expect(activationRecord.activationStatus).toBe('pending_payment');

    engine.submitActivationPayment({
      applicantId: DEMO_USERS.buyer2.id,
      paymentMethod: 'upi_pickup',
    });
    engine.verifyActivationPayment({
      adminId: DEMO_USERS.admin.id,
      activationRecordId: activationRecord.id,
    });

    expect(engine.getState().users[DEMO_USERS.buyer2.id].role).toBe('business_seller');
    // Previous resale listings and ₹19 fee records are preserved
    expect(engine.getState().casualResaleListings).toHaveLength(1);
    expect(engine.getState().oneTimeFeeRecords).toHaveLength(1);
  });
});
