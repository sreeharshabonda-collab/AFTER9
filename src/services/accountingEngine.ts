import {
  DateFilterPreset,
  FinancialLedgerEntry,
  InventoryBatch,
  OfflineReceivable,
  OfflineSale,
  PaymentRecord,
  Product,
  SaleRefund,
  SellerExpense,
  SellerOrder,
  Store,
} from '../types/marketplace';

export interface PurchaseAllocationInputLine {
  productId: string;
  units: number;
  baseCostPaise: number;
  sellingPricePaise: number;
}

export interface PurchaseAllocationResultLine {
  productId: string;
  units: number;
  baseCostPaise: number;
  allocatedLandedCostPaise: number;
  unitCostPaise: number;
  potentialRevenuePaise: number;
  potentialGrossProfitPaise: number;
  grossMarginPct: number;
  breakEvenSellingPricePaise: number;
}

export interface PurchaseAllocationSummary {
  netLandedCostPaise: number;
  lines: PurchaseAllocationResultLine[];
}

/**
 * Allocates delivery/handling/other expenses and voucher discounts fairly across purchase lines
 * using integer paise and largest-remainder rounding so sum(allocated) === netLandedCostPaise.
 */
export function allocatePurchaseCosts(params: {
  lines: PurchaseAllocationInputLine[];
  deliveryChargePaise: number;
  voucherDiscountPaise: number;
  otherExpensePaise: number;
}): PurchaseAllocationSummary {
  const totalBasePaise = params.lines.reduce((s, l) => s + l.baseCostPaise, 0);
  const netAdjustment =
    params.deliveryChargePaise + params.otherExpensePaise - params.voucherDiscountPaise;
  const netLandedCostPaise = totalBasePaise + netAdjustment;

  if (netLandedCostPaise < 0) {
    throw new Error('Voucher discount cannot exceed total purchase cost plus charges');
  }
  if (params.lines.length === 0) {
    return { netLandedCostPaise: 0, lines: [] };
  }

  const denominator = totalBasePaise > 0 ? totalBasePaise : params.lines.length;
  const rawShares = params.lines.map((line, index) => {
    const weight = totalBasePaise > 0 ? line.baseCostPaise : 1;
    const exact = (netLandedCostPaise * weight) / denominator;
    const floored = Math.floor(exact);
    return { index, floored, remainder: exact - floored };
  });

  const allocatedSum = rawShares.reduce((s, r) => s + r.floored, 0);
  let remainingPaise = netLandedCostPaise - allocatedSum;

  const sortedByRemainder = [...rawShares].sort((a, b) => b.remainder - a.remainder);
  const finalAllocations = new Array<number>(params.lines.length);
  for (const item of rawShares) {
    finalAllocations[item.index] = item.floored;
  }
  for (let i = 0; i < sortedByRemainder.length && remainingPaise > 0; i++) {
    finalAllocations[sortedByRemainder[i].index] += 1;
    remainingPaise -= 1;
  }

  const lines: PurchaseAllocationResultLine[] = params.lines.map((line, idx) => {
    const allocatedLandedCostPaise = finalAllocations[idx];
    const unitCostPaise =
      line.units > 0 ? Math.round(allocatedLandedCostPaise / line.units) : 0;
    const potentialRevenuePaise = line.sellingPricePaise * line.units;
    const potentialGrossProfitPaise = potentialRevenuePaise - allocatedLandedCostPaise;
    const grossMarginPct =
      potentialRevenuePaise > 0
        ? Math.round((potentialGrossProfitPaise / potentialRevenuePaise) * 10000) / 100
        : 0;
    const breakEvenSellingPricePaise =
      line.units > 0 ? Math.ceil(allocatedLandedCostPaise / line.units) : 0;

    return {
      productId: line.productId,
      units: line.units,
      baseCostPaise: line.baseCostPaise,
      allocatedLandedCostPaise,
      unitCostPaise,
      potentialRevenuePaise,
      potentialGrossProfitPaise,
      grossMarginPct,
      breakEvenSellingPricePaise,
    };
  });

  return { netLandedCostPaise, lines };
}

export function getDateRangeBounds(params: {
  preset: DateFilterPreset;
  timezone: string;
  customStart?: string;
  customEnd?: string;
  nowMs?: number;
}): { startMs: number; endMs: number } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.preset === 'all_time') {
    return { startMs: 0, endMs: Number.MAX_SAFE_INTEGER };
  }
  if (params.preset === 'custom' && params.customStart && params.customEnd) {
    const startMs = new Date(`${params.customStart}T00:00:00`).getTime();
    const endMs = new Date(`${params.customEnd}T23:59:59.999`).getTime();
    return { startMs, endMs };
  }

  // Format current date in configured timezone (e.g. Asia/Kolkata)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: params.timezone || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayStr = formatter.format(new Date(nowMs));
  const todayStart = new Date(`${todayStr}T00:00:00`).getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  if (params.preset === 'today') {
    return { startMs: todayStart, endMs: todayStart + dayMs - 1 };
  }
  if (params.preset === 'yesterday') {
    return { startMs: todayStart - dayMs, endMs: todayStart - 1 };
  }
  if (params.preset === 'this_week') {
    const dayOfWeek = new Date(todayStart).getDay();
    const diffToMon = (dayOfWeek + 6) % 7;
    return { startMs: todayStart - diffToMon * dayMs, endMs: todayStart + dayMs - 1 };
  }
  // this_month
  const monthStartStr = `${todayStr.slice(0, 7)}-01`;
  const monthStart = new Date(`${monthStartStr}T00:00:00`).getTime();
  return { startMs: monthStart, endMs: todayStart + dayMs - 1 };
}

export interface AccountingSummary {
  totalCapitalContributedPaise: number;
  totalOwnerWithdrawalsPaise: number;
  purchaseExpenditurePaise: number;
  grossSalesRevenuePaise: number;
  refundsPaise: number;
  netRevenuePaise: number;
  cashCollectedPaise: number;
  upiCollectedPaise: number;
  cogsPaise: number | null;
  grossProfitPaise: number | null;
  operatingExpensesPaise: number;
  inventoryLossesPaise: number;
  platformFeeLiabilityPaise: number;
  netOperatingProfitPaise: number | null;
  availableInventoryValuePaise: number;
  reservedInventoryUnits: number;
  recordedCashBalancePaise: number;
  recordedUpiBalancePaise: number;
  outstandingReceivablesPaise: number;
}

export function computeAccountingSummary(params: {
  store: Store;
  products: Product[];
  batches: InventoryBatch[];
  ledger: FinancialLedgerEntry[];
  receivables: OfflineReceivable[];
  sellerOrders: SellerOrder[];
  refunds: SaleRefund[];
  startMs: number;
  endMs: number;
}): AccountingSummary {
  const inRange = (ms: number) => ms >= params.startMs && ms <= params.endMs;
  const storeLedger = params.ledger.filter(
    (e) => e.storeId === params.store.id && inRange(e.occurredAtMs)
  );

  const sumBy = (type: FinancialLedgerEntry['entryType'], method?: FinancialLedgerEntry['paymentMethod']) =>
    storeLedger
      .filter((e) => e.entryType === type && (method ? e.paymentMethod === method : true))
      .reduce((s, e) => s + e.amountPaise, 0);

  const totalCapitalContributedPaise = sumBy('capital_contribution');
  const totalOwnerWithdrawalsPaise = sumBy('owner_withdrawal');
  const purchaseExpenditurePaise = sumBy('purchase');

  const onlineRev = sumBy('online_sale');
  const offlineRev = sumBy('offline_sale');
  const grossSalesRevenuePaise = onlineRev + offlineRev;
  const refundsPaise = sumBy('refund');
  const netRevenuePaise = grossSalesRevenuePaise - refundsPaise;

  const cashCollectedPaise = sumBy('cash_receipt');
  const upiCollectedPaise = sumBy('upi_receipt');

  const cogsEntries = storeLedger.filter((e) => e.entryType === 'cogs');
  const cogsReversed = sumBy('return_reversal');
  const cogsPaise =
    cogsEntries.length > 0
      ? Math.max(0, cogsEntries.reduce((s, e) => s + e.amountPaise, 0) - cogsReversed)
      : null;

  const grossProfitPaise = cogsPaise !== null ? netRevenuePaise - cogsPaise : null;
  const operatingExpensesPaise = sumBy('operating_expense');
  const inventoryLossesPaise = sumBy('inventory_loss');

  // Zero recurring monthly subscription & 0% sales commission under the final business model
  const platformFeeLiabilityPaise = 0;

  const netOperatingProfitPaise =
    grossProfitPaise !== null
      ? grossProfitPaise - operatingExpensesPaise - inventoryLossesPaise - platformFeeLiabilityPaise
      : null;

  // Remaining inventory valuation (all active batches for store)
  const availableInventoryValuePaise = params.batches
    .filter((b) => b.storeId === params.store.id && b.remainingQty > 0)
    .reduce((s, b) => s + b.remainingQty * b.unitCostPaise, 0);

  const reservedInventoryUnits = params.products
    .filter((p) => p.storeId === params.store.id && !p.isArchived)
    .reduce((s, p) => s + p.reservedStock, 0);

  // Recorded Cash & UPI balances (all-time up to endMs for accurate balance sheet)
  const allStoreLedgerToEnd = params.ledger.filter(
    (e) => e.storeId === params.store.id && e.occurredAtMs <= params.endMs
  );
  const computeBalance = (opening: number, method: 'cash' | 'upi_pickup') => {
    let bal = opening;
    for (const e of allStoreLedgerToEnd) {
      if (e.paymentMethod !== method) continue;
      if (
        e.entryType === 'cash_receipt' ||
        e.entryType === 'upi_receipt' ||
        e.entryType === 'receivable_collection' ||
        e.entryType === 'capital_contribution' ||
        (e.entryType === 'balance_adjustment' && e.direction === 'credit')
      ) {
        bal += e.amountPaise;
      } else if (
        e.entryType === 'owner_withdrawal' ||
        e.entryType === 'refund' ||
        (e.entryType === 'balance_adjustment' && e.direction === 'debit')
      ) {
        bal -= e.amountPaise;
      }
    }
    return bal;
  };

  const recordedCashBalancePaise = computeBalance(params.store.openingCashPaise, 'cash');
  const recordedUpiBalancePaise = computeBalance(params.store.openingUpiPaise, 'upi_pickup');

  const outstandingReceivablesPaise = params.receivables
    .filter((r) => r.storeId === params.store.id)
    .reduce((s, r) => s + Math.max(0, r.originalAmountPaise - r.amountReceivedPaise), 0);

  return {
    totalCapitalContributedPaise,
    totalOwnerWithdrawalsPaise,
    purchaseExpenditurePaise,
    grossSalesRevenuePaise,
    refundsPaise,
    netRevenuePaise,
    cashCollectedPaise,
    upiCollectedPaise,
    cogsPaise,
    grossProfitPaise,
    operatingExpensesPaise,
    inventoryLossesPaise,
    platformFeeLiabilityPaise,
    netOperatingProfitPaise,
    availableInventoryValuePaise,
    reservedInventoryUnits,
    recordedCashBalancePaise,
    recordedUpiBalancePaise,
    outstandingReceivablesPaise,
  };
}

export interface ProductBIStat {
  productId: string;
  name: string;
  unitsSold: number;
  revenuePaise: number;
  cogsPaise: number | null;
  grossProfitPaise: number | null;
  marginPct: number | null;
}

export interface BusinessIntelligenceReport {
  hasSufficientData: boolean;
  bestSellingProducts: ProductBIStat[];
  highestProfitProducts: ProductBIStat[];
  slowMovingProducts: Product[];
  onlineSalesPaise: number;
  offlineSalesPaise: number;
  cashReceiptsPaise: number;
  upiReceiptsPaise: number;
  peakOrderHourLabel: string;
  dailySalesTrend: { date: string; revenuePaise: number; count: number }[];
  upcomingExpiryBatches: InventoryBatch[];
  lowStockProducts: Product[];
}

export function computeBusinessIntelligence(params: {
  store: Store;
  products: Product[];
  batches: InventoryBatch[];
  sellerOrders: SellerOrder[];
  paymentRecords: PaymentRecord[];
  offlineSales: OfflineSale[];
  expenses: SellerExpense[];
  nowMs?: number;
}): BusinessIntelligenceReport {
  const nowMs = params.nowMs ?? Date.now();
  const storeProducts = params.products.filter(
    (p) => p.storeId === params.store.id && !p.isArchived
  );
  const completedOnline = params.sellerOrders.filter(
    (o) => o.storeId === params.store.id && o.status === 'completed'
  );
  const storeOffline = params.offlineSales.filter((s) => s.storeId === params.store.id);

  const statMap = new Map<string, ProductBIStat>();
  for (const p of storeProducts) {
    statMap.set(p.id, {
      productId: p.id,
      name: p.name,
      unitsSold: 0,
      revenuePaise: 0,
      cogsPaise: null,
      grossProfitPaise: null,
      marginPct: null,
    });
  }

  let onlineSalesPaise = 0;
  let cashReceiptsPaise = 0;
  let upiReceiptsPaise = 0;
  const hourCounts = new Map<number, number>();
  const dailyMap = new Map<string, { revenuePaise: number; count: number }>();

  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: params.store.businessTimezone || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const hourFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: params.store.businessTimezone || 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  });

  for (const o of completedOnline) {
    onlineSalesPaise += o.subtotalPaise;
    if (o.paymentMethod === 'cash') cashReceiptsPaise += o.subtotalPaise;
    else upiReceiptsPaise += o.subtotalPaise;

    const ts = o.completedAtMs ?? o.createdAtMs;
    const hr = Number(hourFmt.format(new Date(ts))) % 24;
    hourCounts.set(hr, (hourCounts.get(hr) ?? 0) + 1);

    const d = dateFmt.format(new Date(ts));
    const curD = dailyMap.get(d) ?? { revenuePaise: 0, count: 0 };
    dailyMap.set(d, { revenuePaise: curD.revenuePaise + o.subtotalPaise, count: curD.count + 1 });

    for (const item of o.items) {
      const st = statMap.get(item.productId);
      if (st) {
        st.unitsSold += item.quantity;
        st.revenuePaise += item.lineTotalPaise;
      }
    }
  }

  let offlineSalesPaise = 0;
  for (const s of storeOffline) {
    offlineSalesPaise += s.totalPaise;
    if (s.isPaid) {
      if (s.paymentMethod === 'cash') cashReceiptsPaise += s.totalPaise;
      else upiReceiptsPaise += s.totalPaise;
    }

    const d = dateFmt.format(new Date(s.soldAtMs));
    const curD = dailyMap.get(d) ?? { revenuePaise: 0, count: 0 };
    dailyMap.set(d, { revenuePaise: curD.revenuePaise + s.totalPaise, count: curD.count + 1 });

    const st = statMap.get(s.productId);
    if (st) {
      st.unitsSold += s.quantity;
      st.revenuePaise += s.totalPaise;
      if (s.cogsPaise !== null) {
        st.cogsPaise = (st.cogsPaise ?? 0) + s.cogsPaise;
      }
    }
  }

  for (const st of statMap.values()) {
    if (st.cogsPaise !== null && st.revenuePaise > 0) {
      st.grossProfitPaise = st.revenuePaise - st.cogsPaise;
      st.marginPct = Math.round((st.grossProfitPaise / st.revenuePaise) * 10000) / 100;
    }
  }

  const stats = Array.from(statMap.values());
  const bestSellingProducts = [...stats]
    .filter((s) => s.unitsSold > 0)
    .sort((a, b) => b.unitsSold - a.unitsSold);

  const highestProfitProducts = [...stats]
    .filter((s) => s.grossProfitPaise !== null)
    .sort((a, b) => (b.grossProfitPaise ?? 0) - (a.grossProfitPaise ?? 0));

  const slowMovingProducts = storeProducts.filter(
    (p) => (statMap.get(p.id)?.unitsSold ?? 0) === 0 && p.physicalStock > 0
  );

  let peakHour = -1;
  let peakCount = 0;
  for (const [hr, cnt] of hourCounts.entries()) {
    if (cnt > peakCount) {
      peakHour = hr;
      peakCount = cnt;
    }
  }
  const peakOrderHourLabel =
    peakHour >= 0
      ? `${String(peakHour).padStart(2, '0')}:00 – ${String((peakHour + 1) % 24).padStart(2, '0')}:00`
      : 'Insufficient data';

  const dailySalesTrend = Array.from(dailyMap.entries())
    .map(([date, v]) => ({ date, ...v }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const todayIso = dateFmt.format(new Date(nowMs));
  const in14DaysIso = dateFmt.format(new Date(nowMs + 14 * 24 * 60 * 60 * 1000));
  const upcomingExpiryBatches = params.batches.filter(
    (b) =>
      b.storeId === params.store.id &&
      b.remainingQty > 0 &&
      b.expiryDate &&
      b.expiryDate >= todayIso &&
      b.expiryDate <= in14DaysIso
  );

  const lowStockProducts = storeProducts.filter(
    (p) => Math.max(0, p.physicalStock - p.reservedStock) <= p.lowStockThreshold
  );

  return {
    hasSufficientData: completedOnline.length + storeOffline.length > 0,
    bestSellingProducts,
    highestProfitProducts,
    slowMovingProducts,
    onlineSalesPaise,
    offlineSalesPaise,
    cashReceiptsPaise,
    upiReceiptsPaise,
    peakOrderHourLabel,
    dailySalesTrend,
    upcomingExpiryBatches,
    lowStockProducts,
  };
}


// ============================================================================
// PHASE 9: BUSINESS PORTFOLIO VALUATION, HISTORICAL SERIES & PRODUCT HOLDINGS
// ============================================================================

export type PortfolioTimeframe = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL' | 'CUSTOM';

export interface BusinessPortfolioSummary {
  investedCapitalPaise: number;
  cumulativeWithdrawalsPaise: number;
  remainingInventoryValuePaise: number;
  recordedCashBalancePaise: number;
  recordedUpiBalancePaise: number;
  outstandingReceivablesPaise: number;
  currentPortfolioValuePaise: number;
  actualGainLossPaise: number;
  simpleOverallRoiPct: number | null;
  totalSalesRevenuePaise: number;
  realizedGrossProfitPaise: number | null;
  realizedNetProfitPaise: number | null;
  expectedProfitRemainingPaise: number | null;
  totalExpensesPaise: number;
  damagedLossPaise: number;
}

export interface PortfolioSeriesPoint {
  timestampMs: number;
  dateLabel: string;
  dateTimeLabel: string;
  investedCapitalPaise: number;
  portfolioValuePaise: number;
  inventoryValuePaise: number;
  cashAndBankPaise: number;
  receivablesValuePaise: number;
  cumulativeSalesRevenuePaise: number;
  cumulativePurchaseExpenditurePaise: number;
  actualProfitLossPaise: number;
  eventSummary?: string;
}

export interface ProductHoldingSummary {
  productId: string;
  name: string;
  imageSrc: string;
  purchasedQty: number;
  soldQty: number;
  availableQty: number;
  reservedQty: number;
  damagedQty: number;
  avgPurchaseCostPaise: number | null;
  hasMissingCostData: boolean;
  currentSellingPricePaise: number;
  remainingInventoryValuePaise: number;
  completedSalesRevenuePaise: number;
  cogsSoldPaise: number | null;
  realizedGrossProfitPaise: number | null;
  realizedReturnPct: number | null;
  expectedProfitRemainingPaise: number | null;
  miniTrendPaise: number[];
}

export interface PeriodProfitLossPoint {
  periodLabel: string;
  revenuePaise: number;
  cogsPaise: number;
  expensesAndLossPaise: number;
  netProfitPaise: number;
}

export function computeBusinessPortfolio(params: {
  store: Store;
  products: Product[];
  batches: InventoryBatch[];
  ledger: FinancialLedgerEntry[];
  receivables: OfflineReceivable[];
  sellerOrders: SellerOrder[];
  refunds: SaleRefund[];
  endMs?: number;
}): BusinessPortfolioSummary {
  const endMs = params.endMs ?? Number.MAX_SAFE_INTEGER;
  const summary = computeAccountingSummary({
    store: params.store,
    products: params.products,
    batches: params.batches,
    ledger: params.ledger,
    receivables: params.receivables,
    sellerOrders: params.sellerOrders,
    refunds: params.refunds,
    startMs: 0,
    endMs,
  });

  const investedCapitalPaise =
    summary.purchaseExpenditurePaise + summary.operatingExpensesPaise;

  const remainingInventoryValuePaise = summary.availableInventoryValuePaise;
  const currentPortfolioValuePaise =
    summary.recordedCashBalancePaise +
    summary.recordedUpiBalancePaise +
    remainingInventoryValuePaise +
    summary.outstandingReceivablesPaise;

  const actualGainLossPaise =
    currentPortfolioValuePaise + summary.totalOwnerWithdrawalsPaise - investedCapitalPaise;

  const simpleOverallRoiPct =
    investedCapitalPaise > 0
      ? Math.round((actualGainLossPaise / investedCapitalPaise) * 10000) / 100
      : null;

  // Expected profit from remaining unsold units (only where batch cost is known)
  const storeBatches = params.batches.filter(
    (b) => b.storeId === params.store.id && b.remainingQty > 0
  );
  let expectedProfitRemainingPaise: number | null = null;
  if (storeBatches.length > 0) {
    let expectedRevRemaining = 0;
    for (const b of storeBatches) {
      const prod = params.products.find((p) => p.id === b.productId);
      if (prod) {
        expectedRevRemaining += b.remainingQty * prod.pricePaise;
      }
    }
    expectedProfitRemainingPaise = expectedRevRemaining - remainingInventoryValuePaise;
  }

  return {
    investedCapitalPaise,
    cumulativeWithdrawalsPaise: summary.totalOwnerWithdrawalsPaise,
    remainingInventoryValuePaise,
    recordedCashBalancePaise: summary.recordedCashBalancePaise,
    recordedUpiBalancePaise: summary.recordedUpiBalancePaise,
    outstandingReceivablesPaise: summary.outstandingReceivablesPaise,
    currentPortfolioValuePaise,
    actualGainLossPaise,
    simpleOverallRoiPct,
    totalSalesRevenuePaise: summary.netRevenuePaise,
    realizedGrossProfitPaise: summary.grossProfitPaise,
    realizedNetProfitPaise: summary.netOperatingProfitPaise,
    expectedProfitRemainingPaise,
    totalExpensesPaise: summary.operatingExpensesPaise,
    damagedLossPaise: summary.inventoryLossesPaise,
  };
}

export function buildPortfolioHistorySeries(params: {
  store: Store;
  ledger: FinancialLedgerEntry[];
  batches: InventoryBatch[];
  receivables: OfflineReceivable[];
  timeframe: PortfolioTimeframe;
  customStart?: string;
  customEnd?: string;
  nowMs?: number;
}): PortfolioSeriesPoint[] {
  const nowMs = params.nowMs ?? Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  let rangeStart = 0;
  let rangeEnd = nowMs;

  if (params.timeframe === '1D') rangeStart = nowMs - dayMs;
  else if (params.timeframe === '1W') rangeStart = nowMs - 7 * dayMs;
  else if (params.timeframe === '1M') rangeStart = nowMs - 30 * dayMs;
  else if (params.timeframe === '3M') rangeStart = nowMs - 90 * dayMs;
  else if (params.timeframe === '6M') rangeStart = nowMs - 180 * dayMs;
  else if (params.timeframe === '1Y') rangeStart = nowMs - 365 * dayMs;
  else if (params.timeframe === 'CUSTOM' && params.customStart && params.customEnd) {
    rangeStart = new Date(`${params.customStart}T00:00:00`).getTime();
    rangeEnd = new Date(`${params.customEnd}T23:59:59.999`).getTime();
  }

  const storeLedger = params.ledger
    .filter((e) => e.storeId === params.store.id && e.occurredAtMs <= rangeEnd)
    .sort((a, b) => a.occurredAtMs - b.occurredAtMs);

  let cashAndBankPaise = params.store.openingCashPaise + params.store.openingUpiPaise;
  let investedCapitalPaise = 0;
  let withdrawalsPaise = 0;
  let inventoryValuePaise = 0;
  let outstandingReceivablesPaise = 0;
  let cumulativeSalesRevenuePaise = 0;
  let cumulativePurchaseExpenditurePaise = 0;

  const fmt = new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    day: 'numeric',
    hour: params.timeframe === '1D' ? '2-digit' : undefined,
    minute: params.timeframe === '1D' ? '2-digit' : undefined,
  });
  const fmtFull = new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const makePoint = (ts: number, eventSummary?: string): PortfolioSeriesPoint => {
    const portfolioValuePaise =
      cashAndBankPaise + inventoryValuePaise + outstandingReceivablesPaise;
    return {
      timestampMs: ts,
      dateLabel: fmt.format(new Date(ts)),
      dateTimeLabel: fmtFull.format(new Date(ts)),
      investedCapitalPaise,
      portfolioValuePaise,
      inventoryValuePaise,
      cashAndBankPaise,
      receivablesValuePaise: outstandingReceivablesPaise,
      cumulativeSalesRevenuePaise,
      cumulativePurchaseExpenditurePaise,
      actualProfitLossPaise: portfolioValuePaise + withdrawalsPaise - investedCapitalPaise,
      eventSummary,
    };
  };

  // Group ledger entries belonging to the same persisted transaction so we never
  // plot intermediate points (e.g. online_sale + cash_receipt + cogs) separately.
  const txGroups: { key: string; occurredAtMs: number; entries: FinancialLedgerEntry[] }[] = [];
  const groupIndexByKey = new Map<string, number>();

  for (const e of storeLedger) {
    const groupKey = e.referenceId ? `${e.referenceType}:${e.referenceId}` : `id:${e.id}`;
    const existingIdx = groupIndexByKey.get(groupKey);
    if (existingIdx !== undefined) {
      txGroups[existingIdx].entries.push(e);
      txGroups[existingIdx].occurredAtMs = Math.max(txGroups[existingIdx].occurredAtMs, e.occurredAtMs);
    } else {
      groupIndexByKey.set(groupKey, txGroups.length);
      txGroups.push({ key: groupKey, occurredAtMs: e.occurredAtMs, entries: [e] });
    }
  }

  const points: PortfolioSeriesPoint[] = [];

  for (const tx of txGroups) {
    let summaryEntry: FinancialLedgerEntry | null = null;
    for (const e of tx.entries) {
      if (
        !summaryEntry ||
        e.entryType === 'online_sale' ||
        e.entryType === 'offline_sale' ||
        e.entryType === 'purchase' ||
        e.entryType === 'operating_expense' ||
        e.entryType === 'owner_withdrawal' ||
        e.entryType === 'receivable_collection'
      ) {
        summaryEntry = e;
      }

      switch (e.entryType) {
        case 'capital_contribution':
          cashAndBankPaise += e.amountPaise;
          break;
        case 'owner_withdrawal':
          withdrawalsPaise += e.amountPaise;
          cashAndBankPaise -= e.amountPaise;
          break;
        case 'purchase':
          investedCapitalPaise += e.amountPaise;
          inventoryValuePaise += e.amountPaise;
          cumulativePurchaseExpenditurePaise += e.amountPaise;
          break;
        case 'cash_receipt':
        case 'upi_receipt':
          cashAndBankPaise += e.amountPaise;
          break;
        case 'receivable_collection':
          cashAndBankPaise += e.amountPaise;
          outstandingReceivablesPaise = Math.max(0, outstandingReceivablesPaise - e.amountPaise);
          break;
        case 'online_sale':
          cumulativeSalesRevenuePaise += e.amountPaise;
          break;
        case 'offline_sale':
          cumulativeSalesRevenuePaise += e.amountPaise;
          if (e.paymentMethod === 'non_cash') {
            outstandingReceivablesPaise += e.amountPaise;
          }
          break;
        case 'cogs':
          inventoryValuePaise = Math.max(0, inventoryValuePaise - e.amountPaise);
          break;
        case 'inventory_loss':
          inventoryValuePaise = Math.max(0, inventoryValuePaise - e.amountPaise);
          break;
        case 'return_reversal':
          inventoryValuePaise += e.amountPaise;
          break;
        case 'operating_expense':
          investedCapitalPaise += e.amountPaise;
          break;
        case 'refund':
          cashAndBankPaise -= e.amountPaise;
          cumulativeSalesRevenuePaise = Math.max(0, cumulativeSalesRevenuePaise - e.amountPaise);
          break;
        case 'balance_adjustment':
          cashAndBankPaise += e.direction === 'credit' ? e.amountPaise : -e.amountPaise;
          break;
      }
    }

    if (tx.occurredAtMs >= rangeStart && summaryEntry) {
      const label = summaryEntry.entryType.replace(/_/g, ' ');
      const inr = `₹${(summaryEntry.amountPaise / 100).toFixed(2)}`;
      points.push(
        makePoint(
          tx.occurredAtMs,
          `${label} • ${inr}${summaryEntry.notes ? ` (${summaryEntry.notes})` : ''}`
        )
      );
    }
  }

  return points;
}

export function computeProductHoldings(params: {
  store: Store;
  products: Product[];
  batches: InventoryBatch[];
  sellerOrders: SellerOrder[];
  offlineSales: OfflineSale[];
  paymentRecords: PaymentRecord[];
}): ProductHoldingSummary[] {
  const storeProducts = params.products.filter((p) => p.storeId === params.store.id && !p.isArchived);
  const completedOnline = params.sellerOrders.filter(
    (o) => o.storeId === params.store.id && o.status === 'completed'
  );
  const storeOffline = params.offlineSales.filter((s) => s.storeId === params.store.id);

  return storeProducts.map((prod) => {
    const prodBatches = params.batches.filter((b) => b.productId === prod.id);
    const purchasedQty = prodBatches.reduce((s, b) => s + b.initialQty, 0);
    const damagedQty = prodBatches.reduce((s, b) => s + b.damagedQty, 0);
    const remainingInventoryValuePaise = prodBatches.reduce(
      (s, b) => s + b.remainingQty * b.unitCostPaise,
      0
    );

    const totalCostKnown = prodBatches.reduce((s, b) => s + b.allocatedLandedCostPaise, 0);
    const hasMissingCostData = prod.physicalStock > 0 && prodBatches.length === 0;
    const avgPurchaseCostPaise =
      purchasedQty > 0 ? Math.round(totalCostKnown / purchasedQty) : null;

    let soldQty = 0;
    let completedSalesRevenuePaise = 0;
    const miniTrendPaise: number[] = [];

    for (const o of completedOnline) {
      for (const item of o.items) {
        if (item.productId === prod.id) {
          soldQty += item.quantity;
          completedSalesRevenuePaise += item.lineTotalPaise;
          miniTrendPaise.push(item.lineTotalPaise);
        }
      }
    }
    for (const off of storeOffline) {
      if (off.productId === prod.id) {
        soldQty += off.quantity;
        completedSalesRevenuePaise += off.totalPaise;
        miniTrendPaise.push(off.totalPaise);
      }
    }

    let cogsSoldPaise: number | null = null;
    if (soldQty > 0 && prodBatches.length > 0) {
      const sortedBatches = [...prodBatches].sort((a, b) => {
        if (a.expiryDate && b.expiryDate && a.expiryDate !== b.expiryDate) {
          return a.expiryDate.localeCompare(b.expiryDate);
        }
        if (a.expiryDate && !b.expiryDate) return -1;
        if (!a.expiryDate && b.expiryDate) return 1;
        return a.createdAtMs - b.createdAtMs;
      });
      let remainingToAccount = soldQty;
      let historicalCogs = 0;
      for (const b of sortedBatches) {
        if (remainingToAccount <= 0) break;
        const consumedFromBatch = Math.max(
          0,
          b.initialQty - b.remainingQty - b.damagedQty - b.expiredQty
        );
        const take = Math.min(remainingToAccount, consumedFromBatch);
        if (take > 0) {
          historicalCogs +=
            b.initialQty > 0
              ? Math.round((take * b.allocatedLandedCostPaise) / b.initialQty)
              : take * b.unitCostPaise;
          remainingToAccount -= take;
        }
      }
      if (remainingToAccount > 0 && avgPurchaseCostPaise !== null) {
        historicalCogs += remainingToAccount * avgPurchaseCostPaise;
      }
      cogsSoldPaise = historicalCogs;
    }

    const realizedGrossProfitPaise =
      soldQty > 0 && cogsSoldPaise !== null ? completedSalesRevenuePaise - cogsSoldPaise : null;
    const realizedReturnPct =
      realizedGrossProfitPaise !== null && cogsSoldPaise !== null && cogsSoldPaise > 0
        ? Math.round((realizedGrossProfitPaise / cogsSoldPaise) * 10000) / 100
        : null;

    const availableQty = Math.max(0, prod.physicalStock - prod.reservedStock);
    const expectedProfitRemainingPaise =
      prodBatches.length > 0
        ? prod.physicalStock * prod.pricePaise - remainingInventoryValuePaise
        : null;

    return {
      productId: prod.id,
      name: prod.name,
      imageSrc: prod.imageSrc,
      purchasedQty,
      soldQty,
      availableQty,
      reservedQty: prod.reservedStock,
      damagedQty,
      avgPurchaseCostPaise,
      hasMissingCostData,
      currentSellingPricePaise: prod.pricePaise,
      remainingInventoryValuePaise,
      completedSalesRevenuePaise,
      cogsSoldPaise,
      realizedGrossProfitPaise,
      realizedReturnPct,
      expectedProfitRemainingPaise,
      miniTrendPaise,
    };
  });
}

export function computePeriodProfitLoss(params: {
  store: Store;
  ledger: FinancialLedgerEntry[];
  granularity: 'daily' | 'weekly' | 'monthly';
  startMs: number;
  endMs: number;
}): PeriodProfitLossPoint[] {
  const storeLedger = params.ledger.filter(
    (e) => e.storeId === params.store.id && e.occurredAtMs >= params.startMs && e.occurredAtMs <= params.endMs
  );
  const map = new Map<string, PeriodProfitLossPoint>();
  const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: params.store.businessTimezone || 'Asia/Kolkata' });

  const keyFor = (ts: number) => {
    const iso = dateFmt.format(new Date(ts));
    if (params.granularity === 'monthly') return iso.slice(0, 7);
    if (params.granularity === 'weekly') {
      const d = new Date(`${iso}T00:00:00`);
      const diff = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - diff);
      return `Wk ${dateFmt.format(d).slice(5)}`;
    }
    return iso.slice(5);
  };

  for (const e of storeLedger) {
    const k = keyFor(e.occurredAtMs);
    const cur = map.get(k) ?? {
      periodLabel: k,
      revenuePaise: 0,
      cogsPaise: 0,
      expensesAndLossPaise: 0,
      netProfitPaise: 0,
    };
    if (e.entryType === 'online_sale' || e.entryType === 'offline_sale') cur.revenuePaise += e.amountPaise;
    else if (e.entryType === 'refund') cur.revenuePaise -= e.amountPaise;
    else if (e.entryType === 'cogs') cur.cogsPaise += e.amountPaise;
    else if (e.entryType === 'return_reversal') cur.cogsPaise = Math.max(0, cur.cogsPaise - e.amountPaise);
    else if (e.entryType === 'operating_expense' || e.entryType === 'inventory_loss') {
      cur.expensesAndLossPaise += e.amountPaise;
    }
    cur.netProfitPaise = cur.revenuePaise - cur.cogsPaise - cur.expensesAndLossPaise;
    map.set(k, cur);
  }

  return Array.from(map.values());
}
