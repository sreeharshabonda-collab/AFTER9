import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../../data/mockData';
import { MarketplaceEngine } from '../marketplaceEngine';

function createCleanStoreEngine() {
  const engine = new MarketplaceEngine();
  const seller = DEMO_USERS.sellerBiscuits;
  const storeId = 'biscuits-store';
  const state = engine.getState();
  // Clear seeded batches/ledger/orders for isolated exact-paise scenario testing
  state.inventoryBatches = [];
  state.financialLedger = [];
  state.sellerOrders = [];
  state.offlineSales = [];
  state.saleRefunds = [];
  state.paymentRecords = [];
  state.offlineReceivables = [];
  const store = state.stores.find((s) => s.id === storeId)!;
  store.openingCashPaise = 0;
  store.openingUpiPaise = 0;
  const prod = state.products.find((p) => p.id === 'bourbon-100g')!;
  prod.physicalStock = 0;
  prod.reservedStock = 0;
  prod.pricePaise = 1500; // ₹15 selling price
  return { engine, sellerId: seller.id, storeId, productId: prod.id };
}

describe('Mandatory Business Portfolio & Accounting Scenarios (1–8)', () => {
  it('Scenarios 1, 2, 3, 5, 6, 7: Cumulative business expenditure, partial/complete sale, reinvestment, withdrawal & operating expense', () => {
    const { engine, sellerId, storeId, productId } = createCleanStoreEngine();
    const t0 = 1_700_000_000_000;

    // Scenario 1: Purchase 100 units at ₹10 each (₹1,000 total landed cost) -> Invested = ₹1,000, Portfolio = ₹1,000, P/L = ₹0
    engine.addStockBatch({
      sellerId,
      storeId,
      productId,
      individualUnits: 100,
      totalCostPaise: 100_000,
      purchaseDate: '2026-12-01',
      batchNumber: 'S1',
      nowMs: t0 + 1000,
    });

    let p = engine.getBusinessPortfolio({ sellerId, storeId, nowMs: t0 + 2000 }).portfolio;
    expect(p.investedCapitalPaise).toBe(100_000);
    expect(p.remainingInventoryValuePaise).toBe(100_000);
    expect(p.totalSalesRevenuePaise).toBe(0);
    expect(p.currentPortfolioValuePaise).toBe(100_000);
    expect(p.actualGainLossPaise).toBe(0);
    expect(p.simpleOverallRoiPct).toBe(0);

    // Scenario 2: Sell 50 units at ₹15 each (₹750 revenue, ₹500 COGS)
    engine.recordOfflineSale({
      sellerId,
      storeId,
      productId,
      quantity: 50,
      unitPricePaise: 1500,
      paymentMethod: 'cash',
      isPaid: true,
      nowMs: t0 + 3000,
    });
    p = engine.getBusinessPortfolio({ sellerId, storeId, nowMs: t0 + 4000 }).portfolio;
    expect(p.investedCapitalPaise).toBe(100_000);
    expect(p.remainingInventoryValuePaise).toBe(50_000);
    expect(p.totalSalesRevenuePaise).toBe(75_000);
    expect(p.currentPortfolioValuePaise).toBe(125_000);
    expect(p.actualGainLossPaise).toBe(25_000);
    expect(p.simpleOverallRoiPct).toBe(25);

    // Scenario 3: Sell remaining 50 units at ₹15 each (total ₹1,500 revenue, ₹1,000 COGS)
    engine.recordOfflineSale({
      sellerId,
      storeId,
      productId,
      quantity: 50,
      unitPricePaise: 1500,
      paymentMethod: 'cash',
      isPaid: true,
      nowMs: t0 + 5000,
    });
    p = engine.getBusinessPortfolio({ sellerId, storeId, nowMs: t0 + 6000 }).portfolio;
    expect(p.remainingInventoryValuePaise).toBe(0);
    expect(p.totalSalesRevenuePaise).toBe(150_000);
    expect(p.currentPortfolioValuePaise).toBe(150_000);
    expect(p.actualGainLossPaise).toBe(50_000);
    expect(p.simpleOverallRoiPct).toBe(50);

    // Scenario 5: Reinvest ₹1,000 into new stock -> Cumulative expenditure rises to ₹2,000, Portfolio = ₹2,500, Gain = ₹500 (25%)
    engine.addStockBatch({
      sellerId,
      storeId,
      productId,
      individualUnits: 100,
      totalCostPaise: 100_000,
      purchaseDate: '2026-12-01',
      batchNumber: 'S5',
      nowMs: t0 + 7000,
    });
    p = engine.getBusinessPortfolio({ sellerId, storeId, nowMs: t0 + 8000 }).portfolio;
    expect(p.investedCapitalPaise).toBe(200_000);
    expect(p.recordedCashBalancePaise).toBe(150_000);
    expect(p.remainingInventoryValuePaise).toBe(100_000);
    expect(p.currentPortfolioValuePaise).toBe(250_000);
    expect(p.actualGainLossPaise).toBe(50_000);
    expect(p.simpleOverallRoiPct).toBe(25);

    // Scenario 6: Owner withdraws ₹200 -> Cash drops by ₹200, Gain remains ₹500
    engine.recordCapitalOrWithdrawal({
      sellerId,
      storeId,
      kind: 'owner_withdrawal',
      paymentMethod: 'cash',
      amountPaise: 20_000,
      nowMs: t0 + 9000,
    });
    p = engine.getBusinessPortfolio({ sellerId, storeId, nowMs: t0 + 10_000 }).portfolio;
    expect(p.currentPortfolioValuePaise).toBe(230_000);
    expect(p.cumulativeWithdrawalsPaise).toBe(20_000);
    expect(p.actualGainLossPaise).toBe(50_000);
    expect(p.simpleOverallRoiPct).toBe(25);

    // Scenario 7: Additional ₹500 operating expense increases cumulative expenditure to ₹2,500 => Gain ₹0
    engine.addSellerExpense({
      sellerId,
      storeId,
      title: 'Packaging & Transport',
      category: 'transport',
      amountPaise: 50_000,
      paymentMethod: 'cash',
      expenseDate: '2026-12-01',
      nowMs: t0 + 11_000,
    });
    p = engine.getBusinessPortfolio({ sellerId, storeId, nowMs: t0 + 12_000 }).portfolio;
    expect(p.investedCapitalPaise).toBe(250_000);
    expect(p.currentPortfolioValuePaise).toBe(230_000);
    expect(p.actualGainLossPaise).toBe(0);
    expect(p.simpleOverallRoiPct).toBe(0);
  });

  it('Scenario 4: Damaged inventory reduces portfolio value by ₹100 (-10% ROI)', () => {
    const { engine, sellerId, storeId, productId } = createCleanStoreEngine();
    const t0 = 1_700_000_000_000;

    engine.addStockBatch({
      sellerId,
      storeId,
      productId,
      individualUnits: 100,
      totalCostPaise: 100_000,
      purchaseDate: '2026-12-01',
      batchNumber: 'S4',
      nowMs: t0 + 1000,
    });
    engine.adjustStock({
      sellerId,
      storeId,
      productId,
      adjustmentType: 'damage',
      quantityDelta: -10,
      notes: 'Damaged',
      nowMs: t0 + 2000,
    });

    const { portfolio, historySeries } = engine.getBusinessPortfolio({
      sellerId,
      storeId,
      nowMs: t0 + 3000,
    });
    expect(portfolio.investedCapitalPaise).toBe(100_000);
    expect(portfolio.remainingInventoryValuePaise).toBe(90_000);
    expect(portfolio.currentPortfolioValuePaise).toBe(90_000);
    expect(portfolio.actualGainLossPaise).toBe(-10_000);
    expect(portfolio.simpleOverallRoiPct).toBe(-10);
    expect(historySeries.length).toBeGreaterThanOrEqual(2);
  });

  it('Scenario 8: Loss-making sale (₹1,000 inventory sold for ₹800 => -₹200 loss, -20% ROI)', () => {
    const { engine, sellerId, storeId, productId } = createCleanStoreEngine();
    const t0 = 1_700_000_000_000;

    engine.addStockBatch({
      sellerId,
      storeId,
      productId,
      individualUnits: 100,
      totalCostPaise: 100_000,
      purchaseDate: '2026-12-01',
      batchNumber: 'S8',
      nowMs: t0 + 1000,
    });
    engine.recordOfflineSale({
      sellerId,
      storeId,
      productId,
      quantity: 100,
      unitPricePaise: 800, // ₹8 each => ₹800 total
      paymentMethod: 'cash',
      isPaid: true,
      nowMs: t0 + 2000,
    });

    const { portfolio, holdings } = engine.getBusinessPortfolio({
      sellerId,
      storeId,
      nowMs: t0 + 3000,
    });
    expect(portfolio.currentPortfolioValuePaise).toBe(80_000);
    expect(portfolio.actualGainLossPaise).toBe(-20_000);
    expect(portfolio.simpleOverallRoiPct).toBe(-20);
    const holding = holdings.find((h) => h.productId === productId)!;
    expect(holding.realizedGrossProfitPaise).toBe(-20_000);
    expect(holding.realizedReturnPct).toBe(-20);
  });

  it('reconciles historical graph receivables without double counting, returns N/A ROI at 0 capital, and uses FEFO batch COGS', () => {
    const { engine, sellerId, storeId, productId } = createCleanStoreEngine();
    const t0 = 1_700_200_000_000;

    // 0. Zero invested capital => ROI is null (N/A) and no synthetic graph points
    const zeroCapRes = engine.getBusinessPortfolio({ sellerId, storeId, nowMs: t0 });
    expect(zeroCapRes.historySeries).toEqual([]);
    const zeroCap = zeroCapRes.portfolio;
    expect(zeroCap.investedCapitalPaise).toBe(0);
    expect(zeroCap.simpleOverallRoiPct).toBeNull();

    // 1. Batch 1: 5 units @ ₹10 (₹50)
    engine.addStockBatch({
      sellerId,
      storeId,
      productId,
      individualUnits: 5,
      totalCostPaise: 5_000,
      purchaseDate: '2026-04-01',
      batchNumber: 'B1',
      nowMs: t0 + 1000,
    });

    // 2. Batch 2: 5 units @ ₹20 (₹100)
    engine.addStockBatch({
      sellerId,
      storeId,
      productId,
      individualUnits: 5,
      totalCostPaise: 10_000,
      purchaseDate: '2026-04-02',
      batchNumber: 'B2',
      nowMs: t0 + 2000,
    });

    // 3. Credit sale (isPaid: false) of 5 units @ ₹30 = ₹150 (consumes Batch 1 @ ₹50 COGS, leaves Batch 2 @ ₹100)
    engine.recordOfflineSale({
      sellerId,
      storeId,
      productId,
      quantity: 5,
      unitPricePaise: 3_000,
      paymentMethod: 'cash',
      isPaid: false,
      customerLabel: 'Credit Buyer',
      nowMs: t0 + 3000,
    });

    // 4. Track credit receivable & partial repayment of ₹60 -> receivables drop from ₹150 to ₹90, cash rises by ₹60
    const recv = engine.addOfflineReceivable({
      sellerId,
      storeId,
      customerIdentifier: 'Credit Buyer',
      originalDate: '2026-04-02',
      originalAmountPaise: 15_000,
      nowMs: t0 + 3000,
    });
    engine.recordReceivableRepayment({
      sellerId,
      storeId,
      receivableId: recv.id,
      amountPaise: 6_000,
      paymentMethod: 'cash',
      nowMs: t0 + 4000,
    });

    const { portfolio, historySeries, holdings } = engine.getBusinessPortfolio({
      sellerId,
      storeId,
      timeframe: 'ALL',
      nowMs: t0 + 5000,
    });

    // Cash: 6,000; Inventory: 10,000; Receivables: 9,000 => 25,000; Invested: 15,000 => Gain: 10,000
    expect(portfolio.currentPortfolioValuePaise).toBe(25_000);
    expect(portfolio.investedCapitalPaise).toBe(15_000);
    expect(portfolio.actualGainLossPaise).toBe(10_000);

    // At t0+1000 (before credit sale), receivables in graph MUST be 0 (not 9,000)
    const b1Point = historySeries.find((p) => p.timestampMs === t0 + 1000)!;
    expect(b1Point.receivablesValuePaise).toBe(0);
    expect(b1Point.portfolioValuePaise).toBe(5_000);

    // Final point in graph must reconcile 1:1 with currentPortfolioValuePaise
    const lastPoint = historySeries[historySeries.length - 1];
    expect(lastPoint.portfolioValuePaise).toBe(portfolio.currentPortfolioValuePaise);
    expect(lastPoint.receivablesValuePaise).toBe(9_000);

    // Product holding COGS must reflect Batch 1 (₹50 = 5,000 paise), NOT blended average (₹75)
    const holding = holdings.find((h) => h.productId === productId)!;
    expect(holding.cogsSoldPaise).toBe(5_000);
    expect(holding.realizedGrossProfitPaise).toBe(10_000);
  });

  it('verifies exact landed cost example: ₹180 purchase + ₹20 travel for 10 units => ₹20/unit, sell @ ₹25 => ₹250 rev, ₹50 profit, 25% return', () => {
    const { engine, sellerId, storeId, productId } = createCleanStoreEngine();
    const t0 = 1_700_300_000_000;

    // 1. Purchase ₹180 + ₹20 travel = ₹200 landed cost for 10 units => ₹20/unit
    const batch = engine.addStockBatch({
      sellerId,
      storeId,
      productId,
      individualUnits: 10,
      totalCostPaise: 18_000,
      deliveryChargePaise: 2_000,
      purchaseDate: '2026-12-02',
      batchNumber: 'EX-200',
      nowMs: t0 + 1000,
    });
    expect(batch.allocatedLandedCostPaise).toBe(20_000);
    expect(batch.unitCostPaise).toBe(2_000);

    // Immediately after purchase: Invested = ₹200, Portfolio = ₹200, Profit = ₹0 (no loss on purchase!)
    let res = engine.getBusinessPortfolio({ sellerId, storeId, timeframe: 'ALL', nowMs: t0 + 1500 });
    expect(res.portfolio.investedCapitalPaise).toBe(20_000);
    expect(res.portfolio.currentPortfolioValuePaise).toBe(20_000);
    expect(res.portfolio.actualGainLossPaise).toBe(0);

    // 2. Sell all 10 units at ₹25 => ₹250 revenue, ₹50 profit, 25% ROI
    engine.recordOfflineSale({
      sellerId,
      storeId,
      productId,
      quantity: 10,
      unitPricePaise: 2_500,
      paymentMethod: 'cash',
      isPaid: true,
      nowMs: t0 + 2000,
    });

    res = engine.getBusinessPortfolio({ sellerId, storeId, timeframe: 'ALL', nowMs: t0 + 3000 });
    expect(res.portfolio.investedCapitalPaise).toBe(20_000);
    expect(res.portfolio.totalSalesRevenuePaise).toBe(25_000);
    expect(res.portfolio.currentPortfolioValuePaise).toBe(25_000);
    expect(res.portfolio.actualGainLossPaise).toBe(5_000);
    expect(res.portfolio.simpleOverallRoiPct).toBe(25);

    // Graph must have exactly 2 points (1 purchase, 1 grouped sale — no intermediate spikes)
    expect(res.historySeries).toHaveLength(2);
    expect(res.historySeries[1].portfolioValuePaise).toBe(25_000);

    const holding = res.holdings.find((h) => h.productId === productId)!;
    expect(holding.completedSalesRevenuePaise).toBe(25_000);
    expect(holding.cogsSoldPaise).toBe(20_000);
    expect(holding.realizedGrossProfitPaise).toBe(5_000);
    expect(holding.realizedReturnPct).toBe(25);
  });
});
