import { describe, expect, it } from 'vitest';
import { MarketplaceEngine } from '../marketplaceEngine';
import { UserProfile } from '../../types/marketplace';

function makeDynamicTestUsers() {
  const admin: UserProfile = {
    id: 'admin-uuid-1',
    displayName: 'Platform Admin',
    campusEmail: 'admin@campus.edu',
    role: 'super_admin',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: false,
    hostelBlock: 'Room 130',
  };
  const applicant: UserProfile = {
    id: 'student-uuid-2',
    displayName: 'New Retail Applicant',
    campusEmail: 'applicant@campus.edu',
    role: 'student_buyer',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    hostelBlock: 'Room 304',
  };
  const buyer: UserProfile = {
    id: 'buyer-uuid-3',
    displayName: 'Campus Buyer',
    campusEmail: 'buyer@campus.edu',
    role: 'student_buyer',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    hostelBlock: 'Room 210',
  };
  return { admin, applicant, buyer };
}

describe('Dynamic Seller Onboarding & Store Isolation', () => {
  it('supports end-to-end dynamic seller onboarding, store creation, PIN verification, isolation, and suspension', () => {
    const engine = new MarketplaceEngine();
    const { admin, applicant, buyer } = makeDynamicTestUsers();
    engine.syncLiveProfiles([admin, applicant, buyer]);

    // 1. Admin creates a new category and a new dynamic store (zero hardcoded store IDs)
    const cat = engine.createCategory({
      adminId: admin.id,
      name: 'Cold Drinks & Coffee',
      slug: 'beverages',
    });
    expect(cat.id).toBe('beverages');

    const { application, activationRecord } = engine.applyForSeller({
      applicantId: applicant.id,
      sellerType: 'business_seller',
      storeName: 'Coffee Corner',
      pickupRoom: 'Room 304',
      description: 'Iced coffee & drinks',
      agreedPricingTerms: true,
    });
    expect(activationRecord.activationFeePaise).toBe(4900);

    // Approve application, submit simulated activation payment, and verify
    engine.reviewSellerApplication({
      adminId: admin.id,
      applicationId: application.id,
      decision: 'approved',
    });
    engine.submitActivationPayment({
      applicantId: applicant.id,
      paymentMethod: 'upi_pickup',
      transactionReference: 'TEST-UPI-49',
    });
    engine.verifyActivationPayment({
      adminId: admin.id,
      activationRecordId: activationRecord.id,
    });

    const newStore = engine.adminCreateStore({
      adminId: admin.id,
      name: 'Coffee Corner',
      ownerId: applicant.id,
      pickupLocationHint: 'Room 304',
      assignedCategories: [cat.id],
    });
    expect(newStore.ownerId).toBe(applicant.id);

    const promoted = engine.getState().users[applicant.id];
    expect(promoted.role).toBe('business_seller');
    expect(promoted.ownedStoreId).toBe(newStore.id);

    // 2. New seller adds a product in their assigned category & stocks it
    const prod = engine.upsertSellerProduct({
      sellerId: applicant.id,
      storeId: newStore.id,
      name: 'Cold Coffee 250ml',
      description: 'Chilled coffee bottle',
      category: cat.id,
      packInfo: '250ml',
      pricePaise: 4000,
      lowStockThreshold: 2,
      isActive: true,
      imageSrc: '/assets/bourbon-100g.jpg',
    });
    expect(prod.storeId).toBe(newStore.id);

    engine.addStockBatch({
      sellerId: applicant.id,
      storeId: newStore.id,
      productId: prod.id,
      batchNumber: 'BATCH-COFFEE-1',
      purchaseDate: '2026-12-02',
      individualUnits: 5,
      totalCostPaise: 12500,
    });

    // 3. Buyer orders from the new dynamic store & seller verifies 4-digit PIN
    const now = 1_770_000_000_000;
    engine.addToCart(buyer.id, prod.id, 2);
    const { sellerOrders } = engine.confirmOrder({
      customerId: buyer.id,
      idempotencyKey: 'idem-dyn-1',
      paymentMethod: 'upi_pickup',
      nowMs: now,
    });
    expect(sellerOrders).toHaveLength(1);
    const so = sellerOrders[0];
    expect(so.storeId).toBe(newStore.id);

    const pin = engine.getCustomerPickupCode(buyer.id, so.id);
    const completed = engine.completeSellerOrder({
      sellerId: applicant.id,
      sellerOrderId: so.id,
      paymentMethod: 'upi_pickup',
      pickupCode: pin,
      nowMs: now + 5000,
    });
    expect(completed.sellerOrder.status).toBe('completed');

    // 4. Isolation: new seller cannot access biscuits-store orders or private records
    const visibleToNewSeller = engine.getOrdersForActor(applicant.id);
    expect(visibleToNewSeller.every((o) => o.storeId === newStore.id)).toBe(true);
    expect(() =>
      engine.upsertSellerProduct({
        sellerId: applicant.id,
        storeId: 'biscuits-store',
        name: 'Unauthorized Item',
        description: 'Should fail',
        category: 'biscuits',
        packInfo: '1pc',
        pricePaise: 1000,
        lowStockThreshold: 2,
        isActive: true,
        imageSrc: '/assets/bourbon-100g.jpg',
      })
    ).toThrow();

    // 5. Admin can suspend and reactivate the new seller
    const suspended = engine.suspendUser(admin.id, applicant.id, 'Audit check');
    expect(suspended.isSuspended).toBe(true);
    const reactivated = engine.reactivateUser(admin.id, applicant.id);
    expect(reactivated.isSuspended).toBe(false);
  });

  it('dynamically registers brand-new remote stores via syncLiveStores without hardcoded IDs', () => {
    const engine = new MarketplaceEngine();
    const { admin, applicant } = makeDynamicTestUsers();
    engine.syncLiveProfiles([admin, applicant]);

    engine.syncLiveStores([
      {
        id: 'midnight-chai-hub',
        ownerId: applicant.id,
        name: 'Midnight Chai Hub',
        roomNumber: 'Room 412',
        operatingHours: '21:00 - 02:00',
        isOpen: true,
        vacationMode: false,
        sellerModel: 'business_seller',
        approvalStatus: 'approved',
      },
    ]);

    const syncedStore = engine.getState().stores.find((s) => s.id === 'midnight-chai-hub');
    expect(syncedStore).toBeDefined();
    expect(syncedStore?.ownerId).toBe(applicant.id);
    expect(engine.getState().users[applicant.id].ownedStoreId).toBe('midnight-chai-hub');
  });
});
