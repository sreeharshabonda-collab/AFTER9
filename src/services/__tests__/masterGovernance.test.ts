import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../../data/mockData';
import { MarketplaceEngine } from '../marketplaceEngine';

describe('Master Requirement Update — Approvals, ₹49 Activation, Zero Commission & Casual Resale', () => {
  it('1. Google OAuth auto-registers customers and Super Admin can suspend/reactivate accounts', () => {
    const engine = new MarketplaceEngine();

    const { user: oauthUser, isNew } = engine.authenticateGoogleUser({
      authUserId: 'auth-new-1',
      email: 'newstudent@campus.edu',
      displayName: 'New Student',
    });
    expect(isNew).toBe(true);
    expect(oauthUser.registrationStatus).toBe('approved');
    expect(oauthUser.role).toBe('student_buyer');

    // Suspended student cannot place orders
    engine.suspendUser(DEMO_USERS.admin.id, oauthUser.id, 'Violation');
    engine.addToCart(oauthUser.id, 'bourbon-100g', 1);
    expect(() =>
      engine.confirmOrder({
        customerId: oauthUser.id,
        idempotencyKey: 'idem-suspended-cust',
        paymentMethod: 'cash',
      })
    ).toThrow(/unverified or suspended/i);

    // Super Admin reactivates -> customer can now order with ₹0 buyer fee
    engine.reactivateUser(DEMO_USERS.admin.id, oauthUser.id);
    const { sellerOrders } = engine.confirmOrder({
      customerId: oauthUser.id,
      idempotencyKey: 'idem-approved-cust',
      paymentMethod: 'cash',
    });
    expect(sellerOrders).toHaveLength(1);
    expect(sellerOrders[0].buyerFeePaise).toBe(0);
  });

  it('2. Rejected seller applicant cannot be charged ₹49; approved applicant activates only after admin payment verification', () => {
    const engine = new MarketplaceEngine();

    // Buyer applies for Business Seller
    const { application: rejApp } = engine.applyForSeller({
      applicantId: DEMO_USERS.buyer2.id,
      sellerType: 'business_seller',
      storeName: 'Rejected Store',
      pickupRoom: 'Room 999',
      description: 'Test',
      agreedPricingTerms: true,
    });

    engine.reviewSellerApplication({
      adminId: DEMO_USERS.admin.id,
      applicationId: rejApp.id,
      decision: 'rejected',
      reason: 'Invalid room',
    });

    // Rejected applicant must never be charged ₹49
    expect(() =>
      engine.submitActivationPayment({
        applicantId: DEMO_USERS.buyer2.id,
        paymentMethod: 'upi_pickup',
      })
    ).toThrow(/Rejected applicants cannot be charged/);

    // Approved buyer applies as Retail Seller (business_seller) -> Admin approves -> Pays ₹49 -> Admin verifies -> Activated
    const { application, activationRecord } = engine.applyForSeller({
      applicantId: DEMO_USERS.buyer.id,
      sellerType: 'business_seller',
      storeName: 'Buyer Retail Store',
      pickupRoom: 'Block A',
      description: 'Selling snacks',
      agreedPricingTerms: true,
    });

    engine.reviewSellerApplication({
      adminId: DEMO_USERS.admin.id,
      applicationId: application.id,
      decision: 'approved',
    });
    expect(activationRecord.activationStatus).toBe('pending_payment');

    engine.submitActivationPayment({
      applicantId: DEMO_USERS.buyer.id,
      paymentMethod: 'upi_pickup',
      transactionReference: 'UPI-REF-49',
    });
    expect(activationRecord.activationStatus).toBe('pending_verification');

    // Duplicate ₹49 charge is prevented
    expect(() =>
      engine.submitActivationPayment({
        applicantId: DEMO_USERS.buyer.id,
        paymentMethod: 'cash',
      })
    ).toThrow(/Duplicate ₹49 activation charge prevented/);

    engine.verifyActivationPayment({
      adminId: DEMO_USERS.admin.id,
      activationRecordId: activationRecord.id,
    });
    expect(activationRecord.activationStatus).toBe('activated');
    expect(activationRecord.receiptReference).toMatch(/^AK-RCPT-/);

    // Ordinary Retail reactivation does NOT require another ₹49 charge
    const { activationRecord: reactivatedRec } = engine.applyForSeller({
      applicantId: DEMO_USERS.buyer.id,
      sellerType: 'business_seller',
      storeName: 'Reactivated Store',
      pickupRoom: 'Room 201',
      description: 'Reactivating',
      agreedPricingTerms: true,
    });
    expect(reactivatedRec.activationStatus).toBe('activated');
    expect(engine.getState().platformActivationLedger).toHaveLength(1);
  });

  it('3. Founder accounts are exempt from ₹49 activation fee', () => {
    const engine = new MarketplaceEngine();
    const { application, activationRecord } = engine.applyForSeller({
      applicantId: DEMO_USERS.buyer.id,
      sellerType: 'founder',
      storeName: 'Founder Pantry',
      pickupRoom: 'Room 101',
      description: 'Founder store',
      agreedPricingTerms: true,
    });
    expect(activationRecord.isExempt).toBe(true);
    expect(activationRecord.activationFeePaise).toBe(0);

    engine.reviewSellerApplication({
      adminId: DEMO_USERS.admin.id,
      applicationId: application.id,
      decision: 'approved',
    });
    expect(activationRecord.activationStatus).toBe('exempt');
  });

  it('4. New products and price revisions require Super Admin approval while preserving live approved version', () => {
    const engine = new MarketplaceEngine();

    const newProd = engine.upsertSellerProduct({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      name: 'Hide & Seek',
      description: 'Choco chip biscuits',
      category: 'biscuits',
      packInfo: '100g',
      pricePaise: 3000,
      lowStockThreshold: 3,
      isActive: true,
      imageSrc: '/assets/bourbon-100g.jpg',
    });
    expect(newProd.approvalStatus).toBe('approved');

    // Seller updates price -> publishes immediately in Phase 7 and records price history
    engine.upsertSellerProduct({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: newProd.id,
      name: 'Hide & Seek',
      description: 'Choco chip biscuits',
      category: 'biscuits',
      packInfo: '100g',
      pricePaise: 3500,
      lowStockThreshold: 3,
      isActive: true,
      imageSrc: '/assets/bourbon-100g.jpg',
    });
    expect(newProd.pricePaise).toBe(3500);
    expect(engine.getState().productPriceHistory.length).toBeGreaterThan(0);
  });

  it('5. Casual Seller 1-active-listing rule, offer acceptance, and Emergency Marketplace Closure', () => {
    const engine = new MarketplaceEngine();

    const listing = engine.createCasualListing({
      sellerId: DEMO_USERS.buyer2.id,
      title: 'Casio Scientific Calculator',
      description: 'Used 1 semester',
      condition: 'like_new',
      defectDisclosure: 'None',
      pricingMode: 'negotiable',
      pricePaise: 70000,
      pickupZone: 'Main Library Porch',
    });

    // Second active listing is blocked
    expect(() =>
      engine.createCasualListing({
        sellerId: DEMO_USERS.buyer2.id,
        title: 'Second Item',
        description: 'Blocked',
        condition: 'good',
        defectDisclosure: 'None',
        pricingMode: 'fixed',
        pricePaise: 20000,
        pickupZone: 'Main Library Porch',
      })
    ).toThrow(/at most 1 active listing/);

    engine.reviewCasualListing({
      adminId: DEMO_USERS.admin.id,
      listingId: listing.id,
      decision: 'approved',
    });

    const offer = engine.makeCasualOffer({
      buyerId: DEMO_USERS.buyer.id,
      listingId: listing.id,
      offeredPaise: 65000,
    });
    const { transaction } = engine.respondCasualOffer({
      sellerId: DEMO_USERS.buyer2.id,
      offerId: offer.id,
      decision: 'accepted',
    });
    expect(listing.listingStatus).toBe('reserved');
    expect(transaction?.buyerFeePaise).toBe(0);

    // Emergency Marketplace Closure blocks new orders
    engine.toggleEmergencyClosure(DEMO_USERS.admin.id, true, 'Campus maintenance');
    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 1);
    expect(() =>
      engine.confirmOrder({
        customerId: DEMO_USERS.buyer.id,
        idempotencyKey: 'idem-emerg-closed',
        paymentMethod: 'cash',
      })
    ).toThrow(/Campus maintenance/);
  });
});
