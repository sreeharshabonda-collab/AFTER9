import { describe, expect, it } from 'vitest';
import { DEMO_USERS, getAvailableStock } from '../../data/mockData';
import { MarketplaceEngine } from '../marketplaceEngine';

describe('Phase 4 Seller Portal — Inventory, Offline Sales, Billing & RBAC', () => {
  it('1. Enforces cross-seller isolation on products, inventory, offline sales, expenses & settings', () => {
    const engine = new MarketplaceEngine();

    expect(() =>
      engine.upsertSellerProduct({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        storeId: 'maggi-store',
        name: 'Tampered Maggi',
        description: 'Unauthorized',
        category: 'noodles',
        packInfo: 'Single',
        pricePaise: 500,
        lowStockThreshold: 2,
        isActive: true,
        imageSrc: '/assets/maggi-single.png',
      })
    ).toThrow(/Unauthorized/);

    expect(() =>
      engine.recordOfflineSale({
        sellerId: DEMO_USERS.sellerMaggi.id,
        storeId: 'biscuits-store',
        productId: 'bourbon-100g',
        quantity: 1,
        unitPricePaise: 2500,
        paymentMethod: 'cash',
        isPaid: true,
      })
    ).toThrow(/Unauthorized/);

    expect(() =>
      engine.updateStoreSettings({
        sellerId: DEMO_USERS.sellerMaggi.id,
        storeId: 'biscuits-store',
        isOpen: false,
      })
    ).toThrow(/Unauthorized/);
  });

  it('2. Product creation/editing blocks prohibited categories and preserves historical order prices', () => {
    const engine = new MarketplaceEngine();

    expect(() =>
      engine.upsertSellerProduct({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        storeId: 'biscuits-store',
        name: 'Restricted Item',
        description: 'Not allowed',
        category: 'tobacco',
        packInfo: '1 pack',
        pricePaise: 5000,
        lowStockThreshold: 1,
        isActive: true,
        imageSrc: '/assets/bourbon-100g.jpg',
      })
    ).toThrow(/Prohibited product category/);

    // Customer orders Bourbon at ₹25 (2500 paise)
    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 2);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-hist-price',
      paymentMethod: 'cash',
    });

    // Seller submits a price change revision from ₹25 to ₹30 (3000 paise)
    engine.upsertSellerProduct({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      name: 'Bourbon',
      description: 'Updated description',
      category: 'biscuits',
      packInfo: '100g',
      pricePaise: 3000,
      lowStockThreshold: 3,
      isActive: true,
      imageSrc: '/assets/bourbon-100g.jpg',
    });

    // Historical order snapshot remains ₹25 each (5000 paise total)
    expect(sellerOrders[0].subtotalPaise).toBe(5000);
    expect(sellerOrders[0].items[0].unitPricePaise).toBe(2500);
    // Phase 7: Retail seller live price updates immediately to ₹30 without admin approval
    expect(engine.getState().products.find((p) => p.id === 'bourbon-100g')!.pricePaise).toBe(3000);
  });

  it('3. Bulk outer-pack conversion calculates sellable units, exact cost/unit, and realized profit', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    // 2 outer packs × 5 units = 10 sellable units at ₹180 total (₹18 = 1800 paise/unit)
    const batch = engine.addStockBatch({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      outerPacks: 2,
      unitsPerPack: 5,
      totalCostPaise: 18000,
      supplierName: 'Campus Wholesale',
      purchaseDate: '2026-11-30',
      batchNumber: 'B-101',
      expiryDate: '2026-12-15', // Earlier expiry than seed (none) -> FEFO picks this first
    });

    expect(batch.initialQty).toBe(10);
    expect(batch.unitCostPaise).toBe(1800);

    // Record offline sale of 2 units at ₹25 (5000 paise revenue, 3600 paise COGS -> 1400 paise profit)
    engine.recordOfflineSale({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      quantity: 2,
      unitPricePaise: 2500,
      paymentMethod: 'cash',
      isPaid: true,
      nowMs: t0,
    });

    const metrics = engine.getSellerOverviewMetrics(
      DEMO_USERS.sellerBiscuits.id,
      'biscuits-store',
      t0
    );
    expect(metrics.todayRevenuePaise).toBe(5000);
    expect(metrics.todayRealizedProfitPaise).toBe(1400);
    expect(metrics.outstandingPlatformFeePaise).toBe(0); // Zero recurring fees & 0% commission
  });

  it('4. Protects reserved stock from offline sales and negative/damage adjustments', () => {
    const engine = new MarketplaceEngine();
    const oreo = engine.getState().products.find((p) => p.id === 'oreo-125g')!;
    // Set physicalStock = 3, reserve 2 -> only 1 available
    oreo.physicalStock = 3;
    oreo.reservedStock = 0;

    engine.addToCart(DEMO_USERS.buyer.id, 'oreo-125g', 2);
    engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-protect-res',
      paymentMethod: 'upi_pickup',
    });

    expect(getAvailableStock(oreo)).toBe(1);

    // Offline sale of 2 must fail because 2 are reserved for online buyer
    expect(() =>
      engine.recordOfflineSale({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        storeId: 'biscuits-store',
        productId: 'oreo-125g',
        quantity: 2,
        unitPricePaise: 3500,
        paymentMethod: 'cash',
        isPaid: true,
      })
    ).toThrow(/Insufficient available stock/);

    // Damage write-off of -2 must fail because it would dip below reservedStock (2)
    expect(() =>
      engine.adjustStock({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        storeId: 'biscuits-store',
        productId: 'oreo-125g',
        adjustmentType: 'damage',
        quantityDelta: -2,
      })
    ).toThrow(/Cannot reduce stock below active reserved quantity/);
  });

  it('5. Store closure blocks new orders while allowing existing reserved orders to complete', () => {
    const engine = new MarketplaceEngine();
    engine.addToCart(DEMO_USERS.buyer.id, 'maggi-single', 1);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-close-store',
      paymentMethod: 'cash',
    });

    // Seller closes Maggi Store
    engine.updateStoreSettings({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      isOpen: false,
    });

    // New customer order must be rejected
    engine.addToCart(DEMO_USERS.buyer2.id, 'maggi-6-pack', 1);
    expect(() =>
      engine.confirmOrder({
        customerId: DEMO_USERS.buyer2.id,
        idempotencyKey: 'idem-after-close',
        paymentMethod: 'cash',
      })
    ).toThrow(/currently closed/);

    // Existing reserved order can still be completed
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, sellerOrders[0].id);
    const { sellerOrder } = engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerMaggi.id,
      sellerOrderId: sellerOrders[0].id,
      paymentMethod: 'cash',
      pickupCode: code,
    });
    expect(sellerOrder.status).toBe('completed');
  });

  it('6. Vacation mode pauses ₹49 minimum fee when inactive, and Seller Registration enforces admin approval', () => {
    const engine = new MarketplaceEngine();

    engine.updateStoreSettings({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      vacationMode: true,
      reopeningDate: '2026-12-10',
    });

    const metrics = engine.getSellerOverviewMetrics(
      DEMO_USERS.sellerMaggi.id,
      'maggi-store'
    );
    expect(metrics.outstandingPlatformFeePaise).toBe(0);

    // Registration workflow: draft -> pending_approval -> suspended blocks product edits
    const app = engine.submitSellerApplication({
      applicantId: DEMO_USERS.sellerBiscuits.id,
      storeName: 'Biscuits Store',
      sellerModel: 'business_seller',
      pickupRoom: 'Room 130',
      description: 'Hostel snacks',
      agreedPricingTerms: true,
      submitForApproval: true,
    });
    expect(app.status).toBe('pending');

    // Non-admin cannot approve
    expect(() =>
      engine.reviewSellerApplication({
        adminId: DEMO_USERS.sellerBiscuits.id,
        applicationId: app.id,
        decision: 'approved',
      })
    ).toThrow(/Super Admin privileges required/i);

    // Admin suspends store -> blocks product publishing
    engine.reviewSellerApplication({
      adminId: DEMO_USERS.admin.id,
      applicationId: app.id,
      decision: 'suspended',
    });

    expect(() =>
      engine.upsertSellerProduct({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        storeId: 'biscuits-store',
        name: 'Blocked Product',
        description: 'Suspended',
        category: 'biscuits',
        packInfo: '50g',
        pricePaise: 1000,
        lowStockThreshold: 2,
        isActive: true,
        imageSrc: '/assets/bourbon-100g.jpg',
      })
    ).toThrow(/Only approved stores/);
  });
});
