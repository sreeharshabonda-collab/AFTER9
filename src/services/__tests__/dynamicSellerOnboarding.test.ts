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
    buyer.studentVerified = true;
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

  it('removes a seller safely (preserving history, cancelling pending orders, converting to student_buyer) and allows reactivation', () => {
    const engine = new MarketplaceEngine();
    const { admin, applicant, buyer } = makeDynamicTestUsers();
    buyer.studentVerified = true;
    engine.syncLiveProfiles([admin, applicant, buyer]);

    const store = engine.adminCreateStore({
      adminId: admin.id,
      name: 'Removable Seller Mart',
      ownerId: applicant.id,
      pickupLocationHint: 'Room 205',
      assignedCategories: ['snacks'],
    });
    const prod = engine.upsertSellerProduct({
      sellerId: applicant.id,
      storeId: store.id,
      name: 'Waffle Pack',
      description: 'Crispy waffle',
      category: 'snacks',
      packInfo: '1 pack',
      pricePaise: 3000,
      lowStockThreshold: 2,
      isActive: true,
      imageSrc: '/img/waffle.png',
    });
    engine.addStockBatch({
      sellerId: applicant.id,
      storeId: store.id,
      productId: prod.id,
      individualUnits: 5,
      totalCostPaise: 10000,
      fundingSource: 'new_owner_capital',
      purchaseDate: '2026-12-02',
      batchNumber: 'B1',
    });

    // Buyer places a pending reserved order
    engine.addToCart(buyer.id, prod.id, 2);
    const { sellerOrders } = engine.confirmOrder({
      customerId: buyer.id,
      paymentMethod: 'cash',
      idempotencyKey: `idem-rem-${Date.now()}`,
    });
    const order = sellerOrders[0];
    expect(order.status).toBe('reserved');
    expect(engine.getState().products.find((p) => p.id === prod.id)?.reservedStock).toBe(2);

    // Primary Super Admin cannot be removed
    const biscuitsStore = engine.getState().stores.find((s) => s.id === 'biscuits-store')!;
    biscuitsStore.ownerId = admin.id;
    expect(() => engine.adminRemoveSeller(admin.id, 'biscuits-store')).toThrow(/Primary Super Admin/);

    // Remove seller
    const res = engine.adminRemoveSeller(admin.id, store.id, 'End of semester');
    expect(res.cancelledOrders).toBe(1);
    expect(res.unpublishedProducts).toBe(1);

    const updatedOwner = engine.getState().users[applicant.id];
    const updatedStore = engine.getState().stores.find((s) => s.id === store.id)!;
    const updatedProd = engine.getState().products.find((p) => p.id === prod.id)!;
    const updatedOrder = engine.getState().sellerOrders.find((o) => o.id === order.id)!;

    expect(updatedOwner.role).toBe('student_buyer');
    expect(updatedOwner.ownedStoreId).toBeUndefined();
    expect(updatedStore.approvalStatus).toBe('revoked');
    expect(updatedStore.isOpen).toBe(false);
    expect(updatedProd.isActive).toBe(false);
    expect(updatedProd.reservedStock).toBe(0);
    expect(updatedOrder.status).toBe('cancelled');
    // Historical ledger & batches preserved
    expect(engine.getState().inventoryBatches.some((b) => b.storeId === store.id)).toBe(true);
    expect(engine.getState().financialLedger.some((l) => l.storeId === store.id)).toBe(true);

    // New orders are blocked
    expect(() => engine.addToCart(buyer.id, prod.id, 1)).toThrow();

    // Reactivate seller via admin authorization
    engine.adminReactivateSeller(admin.id, store.id, 'New semester');
    expect(engine.getState().users[applicant.id].role).toBe('business_seller');
    expect(engine.getState().stores.find((s) => s.id === store.id)?.approvalStatus).toBe('approved');
    expect(engine.getState().stores.find((s) => s.id === store.id)?.isOpen).toBe(true);
  });
});
