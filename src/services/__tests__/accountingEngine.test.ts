import { describe, expect, it } from 'vitest';
import { DEMO_USERS, getAvailableStock } from '../../data/mockData';
import { allocatePurchaseCosts } from '../accountingEngine';
import { MarketplaceEngine } from '../marketplaceEngine';
import { buildReportCsv } from '../../utils/reportExport';

describe('Phase 5 Accounting, Batch Costing, Appu Receivables, Refunds & BI', () => {
  it('1. Fairly allocates delivery/handling & voucher discounts across multiple products with exact integer paise total', () => {
    const alloc = allocatePurchaseCosts({
      lines: [
        { productId: 'bourbon-100g', units: 10, baseCostPaise: 18000, sellingPricePaise: 2500 },
        { productId: 'oreo-125g', units: 7, baseCostPaise: 19500, sellingPricePaise: 3500 },
      ],
      deliveryChargePaise: 3500,
      voucherDiscountPaise: 1500,
      otherExpensePaise: 500,
    });

    // 18000 + 19500 + 3500 + 500 - 1500 = 40000 paise
    expect(alloc.netLandedCostPaise).toBe(40000);
    const sumAllocated = alloc.lines.reduce((s, l) => s + l.allocatedLandedCostPaise, 0);
    expect(sumAllocated).toBe(40000);
  });

  it('2. Multiple batches with different costs use FEFO and preserve historical profit after price changes', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    // Zero out seed stock so we test pure real batches
    const bourbon = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    bourbon.physicalStock = 0;
    engine.getState().inventoryBatches = [];

    // Batch A: expires earlier, ₹15 (1500 paise/unit)
    engine.addStockBatch({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      individualUnits: 2,
      totalCostPaise: 3000,
      purchaseDate: '2026-11-29',
      batchNumber: 'BATCH-EARLY',
      expiryDate: '2026-12-10',
      nowMs: t0,
    });

    // Batch B: expires later, ₹20 (2000 paise/unit)
    engine.addStockBatch({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      individualUnits: 2,
      totalCostPaise: 4000,
      purchaseDate: '2026-11-30',
      batchNumber: 'BATCH-LATE',
      expiryDate: '2027-01-15',
      nowMs: t0 + 1000,
    });

    // Sell 3 units online -> takes 2 from BATCH-EARLY (3000) + 1 from BATCH-LATE (2000) = 5000 paise COGS
    engine.addToCart(DEMO_USERS.buyer.id, 'bourbon-100g', 3);
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-fefo-1',
      paymentMethod: 'upi_pickup',
      nowMs: t0 + 2000,
    });
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, sellerOrders[0].id);
    engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      sellerOrderId: sellerOrders[0].id,
      paymentMethod: 'upi_pickup',
      pickupCode: code,
      nowMs: t0 + 5000,
    });

    // Seller changes Bourbon selling price from ₹25 to ₹40
    engine.upsertSellerProduct({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      name: 'Bourbon',
      description: 'Updated',
      category: 'biscuits',
      packInfo: '100g',
      pricePaise: 4000,
      lowStockThreshold: 3,
      isActive: true,
      imageSrc: '/assets/bourbon-100g.jpg',
    });

    const { summary } = engine.getAccountingSummary({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      preset: 'all_time',
      nowMs: t0 + 10_000,
    });

    // Historical revenue = 3 * 2500 = 7500; COGS = 5000; Gross Profit = 2500 (unchanged by ₹40 price edit)
    expect(summary.netRevenuePaise).toBe(7500);
    expect(summary.cogsPaise).toBe(5000);
    expect(summary.grossProfitPaise).toBe(2500);
    // Remaining inventory value = 1 unit from BATCH-LATE @ 2000 paise
    expect(summary.availableInventoryValuePaise).toBe(2000);
  });

  it('3. Partial offline receivable (Appu) repayment updates Cash/UPI without double-counting revenue', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    const rec = engine.addOfflineReceivable({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      customerIdentifier: 'Hostel 4 - R210',
      originalDate: '2026-11-25',
      originalAmountPaise: 15000, // ₹150
      nowMs: t0,
    });

    engine.recordReceivableRepayment({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      receivableId: rec.id,
      amountPaise: 5000, // ₹50 partial cash repayment
      paymentMethod: 'cash',
      nowMs: t0 + 1000,
    });

    const { summary } = engine.getAccountingSummary({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      preset: 'all_time',
      nowMs: t0 + 2000,
    });

    expect(summary.outstandingReceivablesPaise).toBe(10000);
    expect(summary.recordedCashBalancePaise).toBe(5000);
    expect(summary.netRevenuePaise).toBe(0); // Must not double-count original sale revenue
  });

  it('4. Expired food batches are excluded from available stock, and inventory losses record cost without revenue', () => {
    const engine = new MarketplaceEngine();
    const bourbon = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    bourbon.physicalStock = 0;
    engine.getState().inventoryBatches = [];

    engine.addStockBatch({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      individualUnits: 4,
      totalCostPaise: 6000,
      purchaseDate: '2026-11-01',
      batchNumber: 'EXP-01',
      expiryDate: '2026-11-10', // Already expired
    });

    // Expired food cannot appear as available for sale
    expect(
      getAvailableStock(bourbon, engine.getState().inventoryBatches, '2026-11-30')
    ).toBe(0);

    // Write off 2 expired units -> records ₹30 (3000 paise) inventory_loss, 0 revenue
    engine.adjustStock({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      adjustmentType: 'expired_writeoff',
      quantityDelta: -2,
      notes: 'Expired batch',
    });

    const { summary } = engine.getAccountingSummary({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      preset: 'all_time',
    });
    expect(summary.inventoryLossesPaise).toBe(3000);
    expect(summary.netRevenuePaise).toBe(0);
  });

  it('5. Refunds reverse revenue & COGS once, prevent duplicates, and CSV reports match ledger totals', () => {
    const engine = new MarketplaceEngine();
    const t0 = 1_700_000_000_000;

    engine.addToCart(DEMO_USERS.buyer.id, 'maggi-single', 2); // ₹30 = 3000 paise
    const { sellerOrders } = engine.confirmOrder({
      customerId: DEMO_USERS.buyer.id,
      idempotencyKey: 'idem-refund-1',
      paymentMethod: 'cash',
      nowMs: t0,
    });
    const code = engine.getCustomerPickupCode(DEMO_USERS.buyer.id, sellerOrders[0].id);
    engine.completeSellerOrder({
      sellerId: DEMO_USERS.sellerMaggi.id,
      sellerOrderId: sellerOrders[0].id,
      paymentMethod: 'cash',
      pickupCode: code,
      nowMs: t0 + 5000,
    });

    // Capital contribution & withdrawal do not distort revenue/expenses
    engine.recordCapitalOrWithdrawal({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      kind: 'capital_contribution',
      paymentMethod: 'cash',
      amountPaise: 50000,
      nowMs: t0 + 6000,
    });

    engine.recordSaleRefund({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      sellerOrderId: sellerOrders[0].id,
      paymentMethod: 'cash',
      reason: 'Damaged packet',
      restockReturned: false,
      nowMs: t0 + 7000,
    });

    // Duplicate refund must be rejected
    expect(() =>
      engine.recordSaleRefund({
        sellerId: DEMO_USERS.sellerMaggi.id,
        storeId: 'maggi-store',
        sellerOrderId: sellerOrders[0].id,
        paymentMethod: 'cash',
        reason: 'Duplicate',
        restockReturned: false,
      })
    ).toThrow(/Refund already recorded/);

    const { startMs, endMs, summary } = engine.getAccountingSummary({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      preset: 'all_time',
      nowMs: t0 + 8000,
    });
    expect(summary.netRevenuePaise).toBe(0);
    expect(summary.totalCapitalContributedPaise).toBe(50000);
    expect(summary.recordedCashBalancePaise).toBe(50000);

    // Report CSV matches summary
    const state = engine.getState();
    const store = state.stores.find((s) => s.id === 'maggi-store')!;
    const bi = engine.getBusinessIntelligence(DEMO_USERS.sellerMaggi.id, 'maggi-store', t0 + 8000);
    const { csv } = buildReportCsv({
      kind: 'profit_and_loss',
      store,
      products: state.products,
      batches: state.inventoryBatches,
      sellerOrders: state.sellerOrders,
      offlineSales: state.offlineSales,
      expenses: state.sellerExpenses,
      ledger: state.financialLedger,
      receivables: state.offlineReceivables,
      summary,
      bi,
      startMs,
      endMs,
    });
    expect(csv).toContain('Net Revenue,0.00');

    // Cross-seller financial access is blocked
    expect(() =>
      engine.getAccountingSummary({
        sellerId: DEMO_USERS.sellerBiscuits.id,
        storeId: 'maggi-store',
        preset: 'all_time',
      })
    ).toThrow(/Unauthorized/);
  });
});
