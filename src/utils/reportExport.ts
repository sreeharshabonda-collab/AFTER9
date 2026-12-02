import { formatInr } from '../data/mockData';
import {
  AccountingSummary,
  BusinessIntelligenceReport,
} from '../services/accountingEngine';
import {
  FinancialLedgerEntry,
  InventoryBatch,
  OfflineReceivable,
  OfflineSale,
  Product,
  SellerExpense,
  SellerOrder,
  Store,
} from '../types/marketplace';

export type ReportKind =
  | 'sales_register'
  | 'purchase_register'
  | 'expense_register'
  | 'inventory_valuation'
  | 'profit_and_loss'
  | 'cash_upi_history'
  | 'outstanding_receivables'
  | 'product_profitability'
  | 'monthly_summary';

function escapeCsv(val: string | number | boolean | undefined | null): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildReportCsv(params: {
  kind: ReportKind;
  store: Store;
  products: Product[];
  batches: InventoryBatch[];
  sellerOrders: SellerOrder[];
  offlineSales: OfflineSale[];
  expenses: SellerExpense[];
  ledger: FinancialLedgerEntry[];
  receivables: OfflineReceivable[];
  summary: AccountingSummary;
  bi: BusinessIntelligenceReport;
  startMs: number;
  endMs: number;
}): { filename: string; csv: string } {
  const inRange = (ms: number) => ms >= params.startMs && ms <= params.endMs;
  const rows: (string | number | boolean | null | undefined)[][] = [];

  switch (params.kind) {
    case 'sales_register': {
      rows.push(['ID', 'Source', 'Date', 'Payment Method', 'Status', 'Total (INR)']);
      for (const o of params.sellerOrders.filter(
        (o) => o.storeId === params.store.id && o.status === 'completed' && o.completedAtMs && inRange(o.completedAtMs)
      )) {
        rows.push([
          o.id,
          'Online',
          new Date(o.completedAtMs!).toISOString(),
          o.paymentMethod,
          o.status,
          (o.subtotalPaise / 100).toFixed(2),
        ]);
      }
      for (const s of params.offlineSales.filter(
        (s) => s.storeId === params.store.id && inRange(s.soldAtMs)
      )) {
        rows.push([
          s.id,
          'Offline',
          new Date(s.soldAtMs).toISOString(),
          s.paymentMethod,
          s.isPaid ? 'Paid' : 'Unpaid',
          (s.totalPaise / 100).toFixed(2),
        ]);
      }
      break;
    }

    case 'purchase_register': {
      rows.push([
        'Batch #',
        'Product',
        'Purchase Date',
        'Supplier',
        'Invoice Ref',
        'Units',
        'Net Landed Cost (INR)',
        'Unit Cost (INR)',
        'Expiry',
      ]);
      for (const b of params.batches.filter(
        (b) => b.storeId === params.store.id && inRange(b.createdAtMs)
      )) {
        rows.push([
          b.batchNumber,
          b.productId,
          b.purchaseDate,
          b.supplierName ?? '',
          b.invoiceRef ?? '',
          b.initialQty,
          (b.allocatedLandedCostPaise / 100).toFixed(2),
          (b.unitCostPaise / 100).toFixed(2),
          b.expiryDate ?? '',
        ]);
      }
      break;
    }

    case 'expense_register': {
      rows.push(['ID', 'Date', 'Title', 'Category', 'Method', 'Amount (INR)', 'Notes']);
      for (const e of params.expenses.filter(
        (e) => e.storeId === params.store.id && inRange(e.createdAtMs)
      )) {
        rows.push([
          e.id,
          e.expenseDate,
          e.title,
          e.category,
          e.paymentMethod,
          (e.amountPaise / 100).toFixed(2),
          e.notes ?? '',
        ]);
      }
      break;
    }

    case 'inventory_valuation': {
      rows.push(['Batch #', 'Product', 'Remaining Qty', 'Unit Cost (INR)', 'Valuation (INR)', 'Expiry']);
      for (const b of params.batches.filter(
        (b) => b.storeId === params.store.id && b.remainingQty > 0
      )) {
        rows.push([
          b.batchNumber,
          b.productId,
          b.remainingQty,
          (b.unitCostPaise / 100).toFixed(2),
          ((b.remainingQty * b.unitCostPaise) / 100).toFixed(2),
          b.expiryDate ?? '',
        ]);
      }
      break;
    }

    case 'profit_and_loss': {
      rows.push(['Metric', 'Amount (INR)']);
      rows.push(['Gross Sales Revenue', (params.summary.grossSalesRevenuePaise / 100).toFixed(2)]);
      rows.push(['Refunds', (params.summary.refundsPaise / 100).toFixed(2)]);
      rows.push(['Net Revenue', (params.summary.netRevenuePaise / 100).toFixed(2)]);
      rows.push([
        'Cost of Goods Sold (COGS)',
        params.summary.cogsPaise !== null ? (params.summary.cogsPaise / 100).toFixed(2) : 'Unavailable',
      ]);
      rows.push([
        'Gross Profit',
        params.summary.grossProfitPaise !== null
          ? (params.summary.grossProfitPaise / 100).toFixed(2)
          : 'Unavailable',
      ]);
      rows.push(['Operating Expenses', (params.summary.operatingExpensesPaise / 100).toFixed(2)]);
      rows.push(['Inventory Losses', (params.summary.inventoryLossesPaise / 100).toFixed(2)]);
      rows.push([
        'Platform Fee Liability',
        (params.summary.platformFeeLiabilityPaise / 100).toFixed(2),
      ]);
      rows.push([
        'Net Operating Profit',
        params.summary.netOperatingProfitPaise !== null
          ? (params.summary.netOperatingProfitPaise / 100).toFixed(2)
          : 'Unavailable',
      ]);
      break;
    }

    case 'cash_upi_history': {
      rows.push(['ID', 'Date', 'Type', 'Method', 'Direction', 'Amount (INR)', 'Notes']);
      for (const l of params.ledger.filter(
        (l) =>
          l.storeId === params.store.id &&
          l.paymentMethod !== 'non_cash' &&
          inRange(l.occurredAtMs)
      )) {
        rows.push([
          l.id,
          new Date(l.occurredAtMs).toISOString(),
          l.entryType,
          l.paymentMethod,
          l.direction,
          (l.amountPaise / 100).toFixed(2),
          l.notes ?? '',
        ]);
      }
      break;
    }

    case 'outstanding_receivables': {
      rows.push(['Customer', 'Original Date', 'Original (INR)', 'Received (INR)', 'Outstanding (INR)', 'Notes']);
      for (const r of params.receivables.filter((r) => r.storeId === params.store.id)) {
        const out = Math.max(0, r.originalAmountPaise - r.amountReceivedPaise);
        rows.push([
          r.customerIdentifier,
          r.originalDate,
          (r.originalAmountPaise / 100).toFixed(2),
          (r.amountReceivedPaise / 100).toFixed(2),
          (out / 100).toFixed(2),
          r.notes ?? '',
        ]);
      }
      break;
    }

    case 'product_profitability': {
      rows.push(['Product', 'Units Sold', 'Revenue (INR)', 'COGS (INR)', 'Gross Profit (INR)', 'Margin %']);
      for (const p of params.bi.bestSellingProducts) {
        rows.push([
          p.name,
          p.unitsSold,
          (p.revenuePaise / 100).toFixed(2),
          p.cogsPaise !== null ? (p.cogsPaise / 100).toFixed(2) : 'Unavailable',
          p.grossProfitPaise !== null ? (p.grossProfitPaise / 100).toFixed(2) : 'Unavailable',
          p.marginPct !== null ? `${p.marginPct}%` : 'Unavailable',
        ]);
      }
      break;
    }

    case 'monthly_summary': {
      rows.push(['Store', params.store.name]);
      rows.push(['Capital Contributed', formatInr(params.summary.totalCapitalContributedPaise)]);
      rows.push(['Net Revenue', formatInr(params.summary.netRevenuePaise)]);
      rows.push(['Recorded Cash Balance', formatInr(params.summary.recordedCashBalancePaise)]);
      rows.push(['Recorded UPI Balance', formatInr(params.summary.recordedUpiBalancePaise)]);
      rows.push(['Inventory Value', formatInr(params.summary.availableInventoryValuePaise)]);
      rows.push(['Outstanding Receivables', formatInr(params.summary.outstandingReceivablesPaise)]);
      rows.push(['Platform Fee Liability', formatInr(params.summary.platformFeeLiabilityPaise)]);
      break;
    }
  }

  const csv = rows.map((row) => row.map(escapeCsv).join(',')).join('\n');
  return {
    filename: `${params.store.id}-${params.kind}.csv`,
    csv,
  };
}

export function downloadCsvFile(filename: string, csvContent: string) {
  if (typeof window === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
