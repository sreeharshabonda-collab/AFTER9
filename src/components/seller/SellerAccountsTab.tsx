import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Download,
  Package,
  Printer,
  Receipt,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { formatInr } from '../../data/mockData';
import {
  AccountingSummary,
  BusinessIntelligenceReport,
  PortfolioTimeframe,
  ProductHoldingSummary,
  buildPortfolioHistorySeries,
  computeBusinessPortfolio,
  computePeriodProfitLoss,
  computeProductHoldings,
} from '../../services/accountingEngine';
import {
  DateFilterPreset,
  FinancialLedgerEntry,
  InventoryBatch,
  OfflineReceivable,
  OfflineSale,
  PaymentMethod,
  PaymentRecord,
  Product,
  SaleRefund,
  SellerExpense,
  SellerOrder,
  SellerPortalTab,
  Store,
} from '../../types/marketplace';
import { ReportKind, buildReportCsv, downloadCsvFile } from '../../utils/reportExport';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface SellerAccountsTabProps {
  store: Store;
  products: Product[];
  batches: InventoryBatch[];
  sellerOrders: SellerOrder[];
  offlineSales: OfflineSale[];
  expenses: SellerExpense[];
  ledger: FinancialLedgerEntry[];
  receivables: OfflineReceivable[];
  paymentRecords?: PaymentRecord[];
  refunds?: SaleRefund[];
  preset: DateFilterPreset;
  onChangePreset: (preset: DateFilterPreset) => void;
  summary: AccountingSummary;
  bi: BusinessIntelligenceReport;
  startMs: number;
  endMs: number;
  onNavigateTab?: (tab: SellerPortalTab) => void;
  onAddExpense: (params: {
    title: string;
    category: string;
    amountPaise: number;
    paymentMethod: PaymentMethod;
    expenseDate: string;
    notes?: string;
  }) => string | null;
  onRecordCapitalOrWithdrawal: (params: {
    kind: 'capital_contribution' | 'owner_withdrawal' | 'balance_adjustment';
    paymentMethod: PaymentMethod;
    amountPaise: number;
    direction?: 'credit' | 'debit';
    notes?: string;
  }) => string | null;
}

const REPORT_LIST: { kind: ReportKind; label: string }[] = [
  { kind: 'profit_and_loss', label: 'Profit & Loss' },
  { kind: 'sales_register', label: 'Sales Register' },
  { kind: 'purchase_register', label: 'Purchase Register' },
  { kind: 'expense_register', label: 'Expense Register' },
  { kind: 'inventory_valuation', label: 'Inventory Valuation' },
  { kind: 'cash_upi_history', label: 'Cash & UPI History' },
  { kind: 'outstanding_receivables', label: 'Offline Receivables' },
  { kind: 'product_profitability', label: 'Product Profitability' },
  { kind: 'monthly_summary', label: 'Monthly Summary' },
];

const TIMEFRAMES: PortfolioTimeframe[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL', 'CUSTOM'];

export const SellerAccountsTab: React.FC<SellerAccountsTabProps> = ({
  store,
  products,
  batches,
  sellerOrders,
  offlineSales,
  expenses,
  ledger,
  receivables,
  paymentRecords = [],
  refunds = [],
  preset,
  onChangePreset,
  summary,
  bi,
  startMs,
  endMs,
  onNavigateTab,
  onAddExpense,
  onRecordCapitalOrWithdrawal,
}) => {
  const [sectionView, setSectionView] = useState<'portfolio' | 'pnl'>('portfolio');
  const [timeframe, setTimeframe] = useState<PortfolioTimeframe>('ALL');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [showOverlayMetric, setShowOverlayMetric] = useState<
    'none' | 'revenue' | 'inventory' | 'profit' | 'cash'
  >('none');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [selectedHolding, setSelectedHolding] = useState<ProductHoldingSummary | null>(null);
  const [pnlGranularity, setPnlGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [showSecondary, setShowSecondary] = useState(false);

  // Quick Action Forms
  const [activeAction, setActiveAction] = useState<'none' | 'capital' | 'expense'>('none');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('transport');
  const [amountInr, setAmountInr] = useState('');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [capKind, setCapKind] = useState<
    'capital_contribution' | 'owner_withdrawal' | 'balance_adjustment'
  >('capital_contribution');
  const [capMethod, setCapMethod] = useState<PaymentMethod>('cash');
  const [capAmountInr, setCapAmountInr] = useState('');
  const [capNotes, setCapNotes] = useState('');
  const [capError, setCapError] = useState<string | null>(null);

  const portfolio = useMemo(
    () =>
      computeBusinessPortfolio({
        store,
        products,
        batches,
        ledger,
        receivables,
        sellerOrders,
        refunds,
      }),
    [store, products, batches, ledger, receivables, sellerOrders, refunds]
  );

  const historySeries = useMemo(
    () =>
      buildPortfolioHistorySeries({
        store,
        ledger,
        batches,
        receivables,
        timeframe,
        customStart,
        customEnd,
      }),
    [store, ledger, batches, receivables, timeframe, customStart, customEnd]
  );

  const holdings = useMemo(
    () =>
      computeProductHoldings({
        store,
        products,
        batches,
        sellerOrders,
        offlineSales,
        paymentRecords,
      }),
    [store, products, batches, sellerOrders, offlineSales, paymentRecords]
  );

  const periodPnL = useMemo(
    () =>
      computePeriodProfitLoss({
        store,
        ledger,
        granularity: pnlGranularity,
        startMs,
        endMs,
      }),
    [store, ledger, pnlGranularity, startMs, endMs]
  );

  const gainColor =
    portfolio.actualGainLossPaise > 0
      ? 'text-[#22C55E]'
      : portfolio.actualGainLossPaise < 0
        ? 'text-red-400'
        : 'text-[#9CA3AF]';

  const perfStroke =
    portfolio.actualGainLossPaise > 0
      ? '#22C55E'
      : portfolio.actualGainLossPaise < 0
        ? '#EF4444'
        : '#9CA3AF';

  // SVG chart coordinates
  const chartW = 640;
  const chartH = 200;
  const padX = 16;
  const padY = 18;
  const allVals = historySeries.flatMap((p) => {
    const vals = [p.investedCapitalPaise, p.portfolioValuePaise];
    if (showOverlayMetric === 'revenue') vals.push(p.cumulativeSalesRevenuePaise);
    if (showOverlayMetric === 'inventory') vals.push(p.inventoryValuePaise);
    if (showOverlayMetric === 'profit') vals.push(p.actualProfitLossPaise);
    if (showOverlayMetric === 'cash') vals.push(p.cashAndBankPaise);
    return vals;
  });
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(100, ...allVals);
  const span = Math.max(1, maxVal - minVal);
  const toX = (i: number) =>
    historySeries.length <= 1
      ? chartW / 2
      : padX + (i / (historySeries.length - 1)) * (chartW - padX * 2);
  const toY = (v: number) =>
    chartH - padY - ((v - minVal) / span) * (chartH - padY * 2);

  const buildPath = (getter: (p: (typeof historySeries)[number]) => number) =>
    historySeries
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(getter(p)).toFixed(1)}`)
      .join(' ');

  const activePoint =
    hoverIdx !== null && historySeries[hoverIdx]
      ? historySeries[hoverIdx]
      : historySeries[historySeries.length - 1] ?? null;

  const handleExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = Math.round((Number(amountInr) || 0) * 100);
    const err = onAddExpense({
      title,
      category,
      amountPaise,
      paymentMethod: expMethod,
      expenseDate: new Date().toISOString().slice(0, 10),
      notes,
    });
    if (err) setError(err);
    else {
      setError(null);
      setTitle('');
      setAmountInr('');
      setNotes('');
      setActiveAction('none');
    }
  };

  const handleCap = (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = Math.round((Number(capAmountInr) || 0) * 100);
    const err = onRecordCapitalOrWithdrawal({
      kind: capKind,
      paymentMethod: capMethod,
      amountPaise,
      notes: capNotes,
    });
    if (err) setCapError(err);
    else {
      setCapError(null);
      setCapAmountInr('');
      setCapNotes('');
      setActiveAction('none');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top View & Quick Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-xl border border-white/10 bg-[#0B0B0D] p-1">
          <button
            type="button"
            onClick={() => setSectionView('portfolio')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              sectionView === 'portfolio'
                ? 'bg-[#D4AF37] text-[#0B0B0D]'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            My Business Portfolio
          </button>
          <button
            type="button"
            onClick={() => setSectionView('pnl')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              sectionView === 'pnl'
                ? 'bg-[#D4AF37] text-[#0B0B0D]'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            Profit &amp; Loss Statement
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setCapKind('capital_contribution');
              setActiveAction(activeAction === 'capital' ? 'none' : 'capital');
            }}
          >
            Add Capital / Withdraw
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setActiveAction(activeAction === 'expense' ? 'none' : 'expense')}
          >
            Record Expense
          </Button>
          {onNavigateTab && (
            <>
              <Button variant="primary" size="sm" onClick={() => onNavigateTab('inventory')}>
                Record Purchase / Damage
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onNavigateTab('offline_sales')}>
                Offline Sale
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Inline Quick Action Forms */}
      {activeAction === 'capital' && (
        <Card className="p-4 border-[#D4AF37]/30">
          <form onSubmit={handleCap} className="space-y-3">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
              <Wallet className="h-4 w-4 text-[#D4AF37]" />
              Capital Contribution or Owner Withdrawal
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <select
                value={capKind}
                onChange={(e) => setCapKind(e.target.value as typeof capKind)}
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="capital_contribution">Add Owner Capital (+)</option>
                <option value="owner_withdrawal">Owner Withdrawal (-)</option>
                <option value="balance_adjustment">Balance Adjustment (+)</option>
              </select>
              <select
                value={capMethod}
                onChange={(e) => setCapMethod(e.target.value as PaymentMethod)}
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="cash">Cash</option>
                <option value="upi_pickup">UPI / Bank</option>
              </select>
              <input
                required
                type="number"
                min="1"
                step="0.5"
                value={capAmountInr}
                onChange={(e) => setCapAmountInr(e.target.value)}
                placeholder="Amount (₹)"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-xs text-[#F5F5F5]"
              />
              <input
                value={capNotes}
                onChange={(e) => setCapNotes(e.target.value)}
                placeholder="Notes (optional)"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
            </div>
            {capError ? <p className="text-xs text-red-400">{capError}</p> : null}
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm">
                Save Entry
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setActiveAction('none')}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {activeAction === 'expense' && (
        <Card className="p-4 border-[#D4AF37]/30">
          <form onSubmit={handleExpense} className="space-y-3">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
              <Receipt className="h-4 w-4 text-[#D4AF37]" />
              Record Operating Expense
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Expense title (e.g. Bags)"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="transport">Transport</option>
                <option value="packaging">Packaging</option>
                <option value="utilities">Utilities</option>
                <option value="other">Other</option>
              </select>
              <input
                required
                type="number"
                min="1"
                step="0.5"
                value={amountInr}
                onChange={(e) => setAmountInr(e.target.value)}
                placeholder="Amount (₹)"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-xs text-[#F5F5F5]"
              />
              <select
                value={expMethod}
                onChange={(e) => setExpMethod(e.target.value as PaymentMethod)}
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="cash">Paid by Cash</option>
                <option value="upi_pickup">Paid by UPI</option>
              </select>
            </div>
            {error ? <p className="text-xs text-red-400">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm">
                Save Expense
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setActiveAction('none')}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* 4 PROMINENT PORTFOLIO HERO METRICS */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Invested Amount</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#D4AF37]">
            {formatInr(portfolio.investedCapitalPaise)}
          </p>
          <p className="mt-0.5 text-[10px] text-[#9CA3AF]">Cumulative business expenditure</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Current Portfolio Value</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#F5F5F5]">
            {formatInr(portfolio.currentPortfolioValuePaise)}
          </p>
          <p className="mt-0.5 text-[10px] text-[#9CA3AF]">Cash + Bank + Stock + Recv</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Overall Profit / Loss</p>
          <p className={`mt-1 flex items-center gap-1 font-mono text-xl font-bold ${gainColor}`}>
            {portfolio.actualGainLossPaise > 0 ? (
              <ArrowUpRight className="h-4 w-4" />
            ) : portfolio.actualGainLossPaise < 0 ? (
              <ArrowDownRight className="h-4 w-4" />
            ) : null}
            {portfolio.actualGainLossPaise > 0 ? '+' : ''}
            {formatInr(portfolio.actualGainLossPaise)}
          </p>
          <p className="mt-0.5 text-[10px] text-[#9CA3AF]">
            Includes {formatInr(portfolio.cumulativeWithdrawalsPaise)} withdrawn
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Simple Overall ROI</p>
          <p className={`mt-1 font-mono text-xl font-bold ${gainColor}`}>
            {portfolio.simpleOverallRoiPct === null
              ? 'N/A'
              : `${portfolio.simpleOverallRoiPct > 0 ? '+' : ''}${portfolio.simpleOverallRoiPct}%`}
          </p>
          <p className="mt-0.5 text-[10px] text-[#9CA3AF]">Unsold stock stays an asset</p>
        </Card>
      </div>

      {sectionView === 'portfolio' ? (
        <>
          {/* INTERACTIVE INVESTMENT VS PORTFOLIO GRAPH */}
          <Card className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
                  <TrendingUp className="h-4 w-4 text-[#D4AF37]" />
                  Investment vs Current Portfolio Value
                </h2>
                {activePoint ? (
                  <p className="mt-0.5 font-mono text-xs text-[#9CA3AF]">
                    {activePoint.dateTimeLabel} • Invested:{' '}
                    <span className="text-[#D4AF37]">
                      {formatInr(activePoint.investedCapitalPaise)}
                    </span>{' '}
                    • Portfolio:{' '}
                    <span className={gainColor}>
                      {formatInr(activePoint.portfolioValuePaise)}
                    </span>
                    {activePoint.eventSummary ? ` • ${activePoint.eventSummary}` : ''}
                  </p>
                ) : (
                  <p className="mt-0.5 font-mono text-xs text-[#9CA3AF]">
                    Verified Current Portfolio Value: {formatInr(portfolio.currentPortfolioValuePaise)}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                      timeframe === tf
                        ? 'bg-[#D4AF37] text-[#0B0B0D]'
                        : 'bg-[#0B0B0D] text-[#9CA3AF] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            {timeframe === 'CUSTOM' && (
              <div className="flex flex-wrap gap-2 text-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-8 rounded-lg border border-white/10 bg-[#0B0B0D] px-2 text-[#F5F5F5]"
                />
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-8 rounded-lg border border-white/10 bg-[#0B0B0D] px-2 text-[#F5F5F5]"
                />
              </div>
            )}

            {historySeries.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.06] bg-[#0B0B0D] px-4 text-center">
                <p className="font-mono text-sm font-bold text-[#F5F5F5]">
                  Verified Current Portfolio Value: {formatInr(portfolio.currentPortfolioValuePaise)}
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Insufficient historical data — record persisted transactions (capital, purchases, sales, or expenses) in this period to view portfolio history.
                </p>
              </div>
            ) : (
              <div className="relative w-full overflow-hidden rounded-xl border border-white/[0.06] bg-[#0B0B0D] p-2">
                <div className="flex items-stretch gap-2">
                  <div className="flex flex-col justify-between py-2 text-right font-mono text-[10px] text-[#9CA3AF] select-none">
                    <span>{formatInr(maxVal)}</span>
                    <span>{formatInr(Math.round((maxVal + minVal) / 2))}</span>
                    <span>{formatInr(minVal)}</span>
                  </div>
                  <svg viewBox={`0 0 ${chartW} ${chartH}`} className="h-48 flex-1">
                    <line x1={padX} y1={padY} x2={chartW - padX} y2={padY} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                    <line x1={padX} y1={chartH / 2} x2={chartW - padX} y2={chartH / 2} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                    <line x1={padX} y1={chartH - padY} x2={chartW - padX} y2={chartH - padY} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                    {historySeries.length >= 2 && (
                      <>
                        {/* Gold line: Cumulative Invested Capital */}
                        <path
                          d={buildPath((p) => p.investedCapitalPaise)}
                          fill="none"
                          stroke="#D4AF37"
                          strokeWidth="2"
                          strokeDasharray="4 4"
                        />
                        {/* Performance line: Portfolio Value */}
                        <path
                          d={buildPath((p) => p.portfolioValuePaise)}
                          fill="none"
                          stroke={perfStroke}
                          strokeWidth="2.5"
                        />
                        {/* Optional blue overlay metric */}
                        {showOverlayMetric !== 'none' && (
                          <path
                            d={buildPath((p) =>
                              showOverlayMetric === 'revenue'
                                ? p.cumulativeSalesRevenuePaise
                                : showOverlayMetric === 'inventory'
                                  ? p.inventoryValuePaise
                                  : showOverlayMetric === 'profit'
                                    ? p.actualProfitLossPaise
                                    : p.cashAndBankPaise
                            )}
                            fill="none"
                            stroke="#60A5FA"
                            strokeWidth="1.75"
                          />
                        )}
                      </>
                    )}
                    {historySeries.map((p, idx) => (
                      <circle
                        key={`${p.timestampMs}-${idx}`}
                        cx={toX(idx)}
                        cy={toY(p.portfolioValuePaise)}
                        r={hoverIdx === idx ? 5 : 3}
                        fill={perfStroke}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoverIdx(idx)}
                        onClick={() => setHoverIdx(idx)}
                      />
                    ))}
                  </svg>
                </div>
                {historySeries.length > 0 && (
                  <div className="mt-1 flex items-center justify-between pl-14 pr-2 font-mono text-[10px] text-[#9CA3AF]">
                    <span>{historySeries[0].dateTimeLabel}</span>
                    {historySeries.length > 2 && (
                      <span>{historySeries[Math.floor(historySeries.length / 2)].dateTimeLabel}</span>
                    )}
                    <span>{historySeries[historySeries.length - 1].dateTimeLabel}</span>
                  </div>
                )}
                {activePoint && (
                  <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-white/[0.06] bg-[#19191F] px-3 py-2 font-mono text-[11px] sm:grid-cols-5">
                    <div>
                      <span className="text-[#9CA3AF]">Cash+UPI: </span>
                      <span className="text-[#F5F5F5]">{formatInr(activePoint.cashAndBankPaise)}</span>
                    </div>
                    <div>
                      <span className="text-[#9CA3AF]">Stock: </span>
                      <span className="text-[#F5F5F5]">{formatInr(activePoint.inventoryValuePaise)}</span>
                    </div>
                    <div>
                      <span className="text-[#9CA3AF]">Recv: </span>
                      <span className="text-[#F5F5F5]">{formatInr(activePoint.receivablesValuePaise)}</span>
                    </div>
                    <div>
                      <span className="text-[#9CA3AF]">P/L: </span>
                      <span className={gainColor}>{formatInr(activePoint.actualProfitLossPaise)}</span>
                    </div>
                    <div className="col-span-2 truncate sm:col-span-1 text-[#D4AF37]" title={activePoint.eventSummary ?? ''}>
                      {activePoint.eventSummary ?? activePoint.dateTimeLabel}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-0.5 w-4 bg-[#D4AF37]" /> Invested Capital
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-0.5 w-4" style={{ backgroundColor: perfStroke }} />{' '}
                  Portfolio Value
                </span>
              </div>
              <select
                value={showOverlayMetric}
                onChange={(e) => setShowOverlayMetric(e.target.value as typeof showOverlayMetric)}
                className="h-7 rounded-lg border border-white/10 bg-[#0B0B0D] px-2 text-[11px] text-[#F5F5F5]"
              >
                <option value="none">Overlay: None</option>
                <option value="revenue">Overlay: Sales Revenue</option>
                <option value="inventory">Overlay: Remaining Inventory</option>
                <option value="profit">Overlay: Actual Profit/Loss</option>
                <option value="cash">Overlay: Cash &amp; Bank</option>
              </select>
            </div>
          </Card>

          {/* SECONDARY PORTFOLIO BREAKDOWN (Expandable) */}
          <Card className="p-4">
            <button
              type="button"
              onClick={() => setShowSecondary((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-semibold text-[#F5F5F5] cursor-pointer"
            >
              <span>Asset &amp; Cash Breakdown (Cash, UPI, Remaining Inventory, Receivables)</span>
              <span className="text-[#D4AF37]">{showSecondary ? 'Hide' : 'Show'}</span>
            </button>
            {showSecondary && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5 text-xs">
                <div className="rounded-xl bg-[#0B0B0D] p-3">
                  <p className="text-[11px] text-[#9CA3AF]">Remaining Inventory</p>
                  <p className="mt-1 font-mono font-bold text-[#F5F5F5]">
                    {formatInr(portfolio.remainingInventoryValuePaise)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B0B0D] p-3">
                  <p className="text-[11px] text-[#9CA3AF]">Business Cash</p>
                  <p className="mt-1 font-mono font-bold text-[#F5F5F5]">
                    {formatInr(portfolio.recordedCashBalancePaise)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B0B0D] p-3">
                  <p className="text-[11px] text-[#9CA3AF]">UPI / Bank Balance</p>
                  <p className="mt-1 font-mono font-bold text-[#F5F5F5]">
                    {formatInr(portfolio.recordedUpiBalancePaise)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B0B0D] p-3">
                  <p className="text-[11px] text-[#9CA3AF]">Recoverable Recv.</p>
                  <p className="mt-1 font-mono font-bold text-[#D4AF37]">
                    {formatInr(portfolio.outstandingReceivablesPaise)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B0B0D] p-3">
                  <p className="text-[11px] text-[#9CA3AF]">Expected Stock Profit</p>
                  <p className="mt-1 font-mono font-bold text-[#22C55E]">
                    {portfolio.expectedProfitRemainingPaise !== null
                      ? formatInr(portfolio.expectedProfitRemainingPaise)
                      : 'N/A'}
                  </p>
                </div>
              </div>
            )}
          </Card>

          {/* PRODUCT-WISE PORTFOLIO HOLDINGS */}
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
              <Package className="h-4 w-4 text-[#D4AF37]" />
              Product Performance Holdings ({holdings.length})
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {holdings.map((h) => {
                const retColor =
                  h.realizedGrossProfitPaise === null
                    ? 'text-[#9CA3AF]'
                    : h.realizedGrossProfitPaise > 0
                      ? 'text-[#22C55E]'
                      : h.realizedGrossProfitPaise < 0
                        ? 'text-red-400'
                        : 'text-[#9CA3AF]';
                return (
                  <Card
                    key={h.productId}
                    onClick={() => setSelectedHolding(h)}
                    className="p-4 hover:border-[#D4AF37]/40 transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={h.imageSrc}
                          alt={h.name}
                          className="h-11 w-11 rounded-xl bg-[#0B0B0D] object-contain p-1"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate font-display text-sm font-bold text-[#F5F5F5]">
                              {h.name}
                            </p>
                            {h.hasMissingCostData && (
                              <Badge variant="warning">Cost Missing</Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-[#9CA3AF]">
                            Avail: {h.availableQty} • Sold: {h.soldQty} • Dmg: {h.damagedQty}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-mono text-sm font-bold ${retColor}`}>
                          {h.realizedGrossProfitPaise === null
                            ? 'No sales yet'
                            : `${h.realizedGrossProfitPaise > 0 ? '+' : ''}${formatInr(h.realizedGrossProfitPaise)}`}
                        </p>
                        <p className="font-mono text-[11px] text-[#9CA3AF]">
                          {h.realizedReturnPct !== null ? `${h.realizedReturnPct}% ROI` : 'Stock asset'}
                        </p>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        /* PROFIT & LOSS STATEMENT + DAILY/WEEKLY/MONTHLY BAR CHART */
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['this_week', 'This Week'],
                ['this_month', 'This Month'],
                ['all_time', 'All Time'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangePreset(id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  preset === id
                    ? 'bg-[#D4AF37] text-[#0B0B0D]'
                    : 'border border-white/10 bg-[#19191F] text-[#9CA3AF]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Card className="p-4 sm:p-5 space-y-2.5 text-xs">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
              <BarChart3 className="h-4 w-4 text-[#D4AF37]" />
              Profit &amp; Loss Statement
            </h2>
            <div className="flex justify-between">
              <span className="text-[#9CA3AF]">Completed Sales Revenue (net of refunds)</span>
              <span className="font-mono text-[#F5F5F5]">{formatInr(summary.netRevenuePaise)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9CA3AF]">Minus: Actual Cost of Goods Sold (COGS)</span>
              <span className="font-mono text-[#F5F5F5]">
                {summary.cogsPaise !== null ? formatInr(summary.cogsPaise) : 'No costed sales yet'}
              </span>
            </div>
            <div className="flex justify-between border-t border-white/10 pt-2 font-semibold">
              <span>Gross Profit</span>
              <span className="font-mono text-[#D4AF37]">
                {summary.grossProfitPaise !== null ? formatInr(summary.grossProfitPaise) : '₹0.00'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9CA3AF]">Minus: Operating Expenses</span>
              <span className="font-mono text-red-400">
                -{formatInr(summary.operatingExpensesPaise)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9CA3AF]">Minus: Damaged / Expired Inventory Losses</span>
              <span className="font-mono text-red-400">
                -{formatInr(summary.inventoryLossesPaise)}
              </span>
            </div>
            <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-bold">
              <span>Realized Net Profit / Loss</span>
              <span
                className={`font-mono ${
                  (summary.netOperatingProfitPaise ?? 0) > 0
                    ? 'text-[#22C55E]'
                    : (summary.netOperatingProfitPaise ?? 0) < 0
                      ? 'text-red-400'
                      : 'text-[#9CA3AF]'
                }`}
              >
                {summary.netOperatingProfitPaise !== null
                  ? formatInr(summary.netOperatingProfitPaise)
                  : '₹0.00'}
              </span>
            </div>
          </Card>

          {/* Daily / Weekly / Monthly Bar Chart */}
          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#F5F5F5]">
                Period Profit &amp; Loss
              </h3>
              <div className="flex gap-1">
                {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setPnlGranularity(g)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] capitalize cursor-pointer ${
                      pnlGranularity === g
                        ? 'bg-[#D4AF37] text-[#0B0B0D] font-semibold'
                        : 'bg-[#0B0B0D] text-[#9CA3AF]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
            {periodPnL.length === 0 ? (
              <p className="text-xs text-[#9CA3AF]">No completed transactions in this range.</p>
            ) : (
              <div className="space-y-2">
                {periodPnL.map((pt) => (
                  <div
                    key={pt.periodLabel}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B0B0D] px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-[#9CA3AF]">{pt.periodLabel}</span>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-[#F5F5F5]">Rev: {formatInr(pt.revenuePaise)}</span>
                      <span
                        className={
                          pt.netProfitPaise > 0
                            ? 'text-[#22C55E] font-bold'
                            : pt.netProfitPaise < 0
                              ? 'text-red-400 font-bold'
                              : 'text-[#9CA3AF]'
                        }
                      >
                        Net: {formatInr(pt.netProfitPaise)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Exports */}
          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#F5F5F5]">
                Export &amp; Print Reports (CSV)
              </h3>
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                Print
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {REPORT_LIST.map((r) => (
                <button
                  key={r.kind}
                  type="button"
                  onClick={() => {
                    const { filename, csv } = buildReportCsv({
                      kind: r.kind,
                      store,
                      products,
                      batches,
                      sellerOrders,
                      offlineSales,
                      expenses,
                      ledger,
                      receivables,
                      summary,
                      bi,
                      startMs,
                      endMs,
                    });
                    downloadCsvFile(filename, csv);
                  }}
                  className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-left text-xs text-[#F5F5F5] hover:border-[#D4AF37]/40 cursor-pointer"
                >
                  <span className="truncate">{r.label}</span>
                  <Download className="h-3.5 w-3.5 text-[#D4AF37] shrink-0" />
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Product Holding Detail Modal */}
      <Modal
        isOpen={Boolean(selectedHolding)}
        onClose={() => setSelectedHolding(null)}
        title={selectedHolding?.name ?? ''}
        subtitle="Product-Wise Portfolio Holding"
      >
        {selectedHolding && (
          <div className="space-y-3 text-xs">
            {selectedHolding.hasMissingCostData && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Missing purchase cost data. Record a purchase batch so profit calculations are accurate.
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-[#0B0B0D] p-3">
                <p className="text-[#9CA3AF]">Purchased / Sold / Avail</p>
                <p className="mt-1 font-mono font-bold text-[#F5F5F5]">
                  {selectedHolding.purchasedQty} / {selectedHolding.soldQty} /{' '}
                  {selectedHolding.availableQty}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0B0D] p-3">
                <p className="text-[#9CA3AF]">Reserved / Damaged</p>
                <p className="mt-1 font-mono font-bold text-[#F5F5F5]">
                  {selectedHolding.reservedQty} / {selectedHolding.damagedQty}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0B0D] p-3">
                <p className="text-[#9CA3AF]">Avg Purchase Cost</p>
                <p className="mt-1 font-mono font-bold text-[#D4AF37]">
                  {selectedHolding.avgPurchaseCostPaise !== null
                    ? formatInr(selectedHolding.avgPurchaseCostPaise)
                    : 'Missing'}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0B0D] p-3">
                <p className="text-[#9CA3AF]">Remaining Stock Value</p>
                <p className="mt-1 font-mono font-bold text-[#F5F5F5]">
                  {formatInr(selectedHolding.remainingInventoryValuePaise)}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0B0D] p-3">
                <p className="text-[#9CA3AF]">Completed Sales Revenue</p>
                <p className="mt-1 font-mono font-bold text-[#F5F5F5]">
                  {formatInr(selectedHolding.completedSalesRevenuePaise)}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0B0D] p-3">
                <p className="text-[#9CA3AF]">Realized Gross Profit</p>
                <p className="mt-1 font-mono font-bold text-[#22C55E]">
                  {selectedHolding.realizedGrossProfitPaise !== null
                    ? `${formatInr(selectedHolding.realizedGrossProfitPaise)} (${selectedHolding.realizedReturnPct}%)`
                    : 'Not yet available'}
                </p>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
