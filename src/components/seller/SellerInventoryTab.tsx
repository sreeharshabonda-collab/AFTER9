import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  PackagePlus,
  Wrench,
} from 'lucide-react';
import { formatInr, getAvailableStock } from '../../data/mockData';
import { InventoryBatch, InventoryMovement, Product } from '../../types/marketplace';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';

interface SellerInventoryTabProps {
  products: Product[];
  batches: InventoryBatch[];
  movements: InventoryMovement[];
  onAddBatch: (params: {
    productId: string;
    outerPacks?: number;
    unitsPerPack?: number;
    individualUnits?: number;
    damagedQty?: number;
    totalCostPaise: number;
    deliveryChargePaise?: number;
    voucherDiscountPaise?: number;
    otherExpensePaise?: number;
    sellingPricePaise?: number;
    updatePublishedSellingPrice?: boolean;
    fundingSource?: 'business_funds' | 'new_owner_capital';
    idempotencyKey?: string;
    supplierName?: string;
    invoiceRef?: string;
    purchaseDate: string;
    batchNumber: string;
    expiryDate?: string;
  }) => string | null;
  onAdjustStock: (params: {
    productId: string;
    adjustmentType: 'damage' | 'expired_writeoff' | 'missing' | 'return' | 'adjustment';
    quantityDelta: number;
    notes?: string;
    idempotencyKey?: string;
  }) => string | null;
}

export const SellerInventoryTab: React.FC<SellerInventoryTabProps> = ({
  products,
  batches,
  movements,
  onAddBatch,
  onAdjustStock,
}) => {
  const activeProducts = products.filter((p) => !p.isArchived);
  const [productId, setProductId] = useState(activeProducts[0]?.id ?? '');
  const selectedProd = activeProducts.find((p) => p.id === productId);

  // 7 Primary Purchase Fields
  const [purchasedQty, setPurchasedQty] = useState('10');
  const [buyingPriceInr, setBuyingPriceInr] = useState('180');
  const [travelExpInr, setTravelExpInr] = useState('0');
  const [otherExpInr, setOtherExpInr] = useState('0');
  const [sellingPriceInr, setSellingPriceInr] = useState(
    selectedProd ? String(selectedProd.pricePaise / 100) : '25'
  );
  const [damagedQty, setDamagedQty] = useState('0');
  const [confirmPriceUpdate, setConfirmPriceUpdate] = useState(false);

  // Collapsed Advanced Options
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [outerPacks, setOuterPacks] = useState('');
  const [unitsPerPack, setUnitsPerPack] = useState('');
  const [discountInr, setDiscountInr] = useState('0');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [supplier, setSupplier] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState('');
  const [fundingSource, setFundingSource] = useState<'business_funds' | 'new_owner_capital'>('business_funds');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchSuccess, setBatchSuccess] = useState<string | null>(null);

  // Post-Purchase Damage & Adjustments
  const [adjProductId, setAdjProductId] = useState(activeProducts[0]?.id ?? '');
  const [adjType, setAdjType] = useState<
    'damage' | 'expired_writeoff' | 'missing' | 'return' | 'adjustment'
  >('damage');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNotes, setAdjNotes] = useState('');
  const [adjError, setAdjError] = useState<string | null>(null);
  const [adjSuccess, setAdjSuccess] = useState<string | null>(null);

  // Sync selling price when selected product changes
  useEffect(() => {
    if (selectedProd) {
      setSellingPriceInr(String(selectedProd.pricePaise / 100));
      setConfirmPriceUpdate(false);
    }
  }, [selectedProd?.id]);

  // Live Calculations (integer paise, zero-division safe)
  const packsNum = Math.max(0, Math.floor(Number(outerPacks) || 0));
  const perPackNum = Math.max(0, Math.floor(Number(unitsPerPack) || 0));
  const usingBulk = packsNum > 0 && perPackNum > 0;
  const totalPurchasedUnits = usingBulk
    ? packsNum * perPackNum
    : Math.max(0, Math.floor(Number(purchasedQty) || 0));
  const damagedUnits = Math.max(0, Math.floor(Number(damagedQty) || 0));
  const sellableUnits = Math.max(0, totalPurchasedUnits - damagedUnits);

  const buyingPaise = Math.max(0, Math.round((Number(buyingPriceInr) || 0) * 100));
  const travelPaise = Math.max(0, Math.round((Number(travelExpInr) || 0) * 100));
  const otherPaise = Math.max(0, Math.round((Number(otherExpInr) || 0) * 100));
  const discountPaise = Math.max(0, Math.round((Number(discountInr) || 0) * 100));
  const sellingPaise = Math.max(0, Math.round((Number(sellingPriceInr) || 0) * 100));

  const totalLandedCostPaise = Math.max(0, buyingPaise + travelPaise + otherPaise - discountPaise);
  const costPerPurchasedUnitPaise =
    totalPurchasedUnits > 0 ? Math.round(totalLandedCostPaise / totalPurchasedUnits) : 0;
  const breakEvenPerSellablePaise =
    sellableUnits > 0 ? Math.ceil(totalLandedCostPaise / sellableUnits) : 0;
  const expectedRevenuePaise = sellableUnits * sellingPaise;
  const expectedProfitPaise = expectedRevenuePaise - totalLandedCostPaise;
  const expectedRoiPct =
    totalLandedCostPaise > 0
      ? ((expectedProfitPaise / totalLandedCostPaise) * 100).toFixed(1)
      : '0.0';

  const priceChanged = selectedProd ? sellingPaise !== selectedProd.pricePaise : false;

  const profitColorClass =
    expectedProfitPaise > 0
      ? 'text-[#22C55E]'
      : expectedProfitPaise < 0
        ? 'text-red-400'
        : 'text-[#9CA3AF]';

  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setBatchSuccess(null);

    if (!selectedProd) {
      setBatchError('Please select a product.');
      return;
    }
    if (totalPurchasedUnits <= 0) {
      setBatchError('Purchased quantity must be greater than zero.');
      return;
    }
    if (damagedUnits > totalPurchasedUnits) {
      setBatchError('Damaged quantity cannot exceed purchased quantity.');
      return;
    }

    setIsSubmitting(true);
    const idempotencyKey = `pur-${selectedProd.id}-${Date.now()}-${totalPurchasedUnits}-${totalLandedCostPaise}`;
    const err = onAddBatch({
      productId: selectedProd.id,
      outerPacks: usingBulk ? packsNum : undefined,
      unitsPerPack: usingBulk ? perPackNum : undefined,
      individualUnits: !usingBulk ? totalPurchasedUnits : undefined,
      damagedQty: damagedUnits,
      totalCostPaise: buyingPaise,
      deliveryChargePaise: travelPaise,
      voucherDiscountPaise: discountPaise,
      otherExpensePaise: otherPaise,
      sellingPricePaise: sellingPaise,
      updatePublishedSellingPrice: priceChanged && confirmPriceUpdate,
      fundingSource,
      idempotencyKey,
      supplierName: supplier || undefined,
      invoiceRef: invoiceRef || undefined,
      purchaseDate: purchaseDate || new Date().toISOString().slice(0, 10),
      batchNumber,
      expiryDate: expiryDate || undefined,
    });
    setIsSubmitting(false);

    if (err) {
      setBatchError(err);
    } else {
      setBatchError(null);
      setBatchSuccess(
        `Saved ${sellableUnits} sellable units of ${selectedProd.name}${
          damagedUnits > 0 ? ` (${damagedUnits} damaged recorded separately)` : ''
        }.`
      );
      setDamagedQty('0');
      setTravelExpInr('0');
      setOtherExpInr('0');
      setDiscountInr('0');
      setBatchNumber('');
      setInvoiceRef('');
      setOuterPacks('');
      setUnitsPerPack('');
      setConfirmPriceUpdate(false);
    }
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAdjSuccess(null);
    const qty = Math.floor(Number(adjQty) || 0);
    if (qty <= 0) {
      setAdjError('Enter a positive quantity.');
      return;
    }
    const delta = adjType === 'return' ? qty : -qty;
    const err = onAdjustStock({
      productId: adjProductId,
      adjustmentType: adjType,
      quantityDelta: delta,
      notes: adjNotes.trim() || undefined,
      idempotencyKey: `adj-${adjProductId}-${adjType}-${delta}-${Date.now()}`,
    });
    if (err) {
      setAdjError(err);
    } else {
      setAdjError(null);
      setAdjSuccess(`Recorded ${adjType.replace('_', ' ')} (${delta > 0 ? `+${delta}` : delta} units).`);
      setAdjNotes('');
      setAdjQty('1');
    }
  };

  return (
    <div className="space-y-6">
      {/* Stock Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {activeProducts.map((p) => (
          <Card key={p.id} className="p-3.5">
            <p className="font-display text-sm font-semibold text-[#F5F5F5]">{p.name}</p>
            <p className="mt-1 font-mono text-xs text-[#9CA3AF]">
              Phys: <span className="text-[#F5F5F5]">{p.physicalStock}</span> • Held:{' '}
              <span className="text-[#D4AF37]">{p.reservedStock}</span> • Avail:{' '}
              <span className="text-[#22C55E]">{getAvailableStock(p, batches)}</span>
            </p>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Simplified Purchase Recording Form */}
        <Card className="p-4 sm:p-5">
          <form onSubmit={handleBatchSubmit} className="space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
                <PackagePlus className="h-4 w-4 text-[#D4AF37]" />
                Record Stock Purchase
              </h2>
              <span className="text-[11px] text-[#9CA3AF]">Simple 7-field entry</span>
            </div>

            {/* 1. Select Product */}
            <label className="block text-[11px] font-medium text-[#9CA3AF]">
              1. Select Product
              <select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              >
                {activeProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.packInfo}) — Current: {formatInr(p.pricePaise)}
                  </option>
                ))}
              </select>
            </label>

            {/* 2 & 3. Purchased Quantity + Total Buying Price */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                2. Purchased Quantity (units)
                <input
                  type="number"
                  min="1"
                  required={!usingBulk}
                  disabled={usingBulk}
                  value={usingBulk ? String(totalPurchasedUnits) : purchasedQty}
                  onChange={(e) => setPurchasedQty(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5] disabled:opacity-60"
                />
              </label>

              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                3. Total Buying Price (₹)
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  value={buyingPriceInr}
                  onChange={(e) => setBuyingPriceInr(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
                />
              </label>
            </div>

            {/* 4 & 5. Travel Expenses + Other Expenses */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                4. Travel Expenses (₹)
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={travelExpInr}
                  onChange={(e) => setTravelExpInr(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
                />
              </label>

              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                5. Other Expenses (₹)
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={otherExpInr}
                  onChange={(e) => setOtherExpInr(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
                />
              </label>
            </div>

            {/* 6 & 7. Selling Price per Unit + Damaged Stock Quantity (side-by-side on desktop) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                6. Selling Price per Unit (₹)
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={sellingPriceInr}
                  onChange={(e) => setSellingPriceInr(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
                />
              </label>

              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                7. Damaged Stock Quantity (units)
                <input
                  type="number"
                  min="0"
                  max={Math.max(0, totalPurchasedUnits)}
                  value={damagedQty}
                  onChange={(e) => setDamagedQty(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
                />
              </label>
            </div>

            {priceChanged && selectedProd ? (
              <label className="flex items-start gap-2 rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 p-2.5 text-xs text-[#F5F5F5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmPriceUpdate}
                  onChange={(e) => setConfirmPriceUpdate(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Also update published storefront price from{' '}
                  <strong>{formatInr(selectedProd.pricePaise)}</strong> to{' '}
                  <strong>{formatInr(sellingPaise)}</strong> (leave unchecked for projection only).
                </span>
              </label>
            ) : null}

            {/* Collapsed Optional Advanced Options */}
            <div className="rounded-xl border border-white/10 bg-[#0B0B0D]/60">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F5F5] cursor-pointer"
              >
                <span>Advanced Options (Optional — Bulk Packs, Discounts, Batch &amp; Dates)</span>
                {showAdvanced ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

              {showAdvanced ? (
                <div className="space-y-2.5 border-t border-white/10 p-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="text-[11px] text-[#9CA3AF]">
                      Bulk Outer Packs (optional)
                      <input
                        type="number"
                        min="0"
                        value={outerPacks}
                        onChange={(e) => setOuterPacks(e.target.value)}
                        placeholder="e.g. 2"
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF]">
                      Units per Outer Pack
                      <input
                        type="number"
                        min="0"
                        value={unitsPerPack}
                        onChange={(e) => setUnitsPerPack(e.target.value)}
                        placeholder="e.g. 5"
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF]">
                      Purchase Discount (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={discountInr}
                        onChange={(e) => setDiscountInr(e.target.value)}
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF]">
                      Invoice Reference
                      <input
                        value={invoiceRef}
                        onChange={(e) => setInvoiceRef(e.target.value)}
                        placeholder="Auto / optional"
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF]">
                      Supplier Name
                      <input
                        value={supplier}
                        onChange={(e) => setSupplier(e.target.value)}
                        placeholder="Optional"
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF]">
                      Batch Reference
                      <input
                        value={batchNumber}
                        onChange={(e) => setBatchNumber(e.target.value)}
                        placeholder="Auto-generated if empty"
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF]">
                      Purchase Date
                      <input
                        type="date"
                        value={purchaseDate}
                        onChange={(e) => setPurchaseDate(e.target.value)}
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF]">
                      Expiry Date (optional)
                      <input
                        type="date"
                        value={expiryDate}
                        onChange={(e) => setExpiryDate(e.target.value)}
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                      />
                    </label>
                    <label className="text-[11px] text-[#9CA3AF] sm:col-span-2">
                      Funding Source (optional)
                      <select
                        value={fundingSource}
                        onChange={(e) =>
                          setFundingSource(e.target.value as 'business_funds' | 'new_owner_capital')
                        }
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                      >
                        <option value="business_funds">
                          Existing Business Funds (Reinvestment — keeps invested capital unchanged)
                        </option>
                        <option value="new_owner_capital">
                          New Owner Capital (Records capital contribution + purchase together)
                        </option>
                      </select>
                    </label>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Live Calculation Preview */}
            <div className="rounded-xl border border-[#D4AF37]/25 bg-[#D4AF37]/10 p-3 text-xs space-y-1.5 text-[#F5F5F5]">
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Units (Purchased / Damaged / Sellable):</span>
                <span className="font-mono font-semibold">
                  {totalPurchasedUnits} / {damagedUnits} /{' '}
                  <span className="text-[#22C55E]">{sellableUnits}</span>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Total Landed Purchase Cost:</span>
                <span className="font-mono font-semibold">{formatInr(totalLandedCostPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Cost / Purchased Unit • Break-Even / Sellable:</span>
                <span className="font-mono text-[#D4AF37]">
                  {formatInr(costPerPurchasedUnitPaise)} •{' '}
                  {sellableUnits > 0 ? formatInr(breakEvenPerSellablePaise) : 'N/A'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Expected Revenue (unsold projection):</span>
                <span className="font-mono">{formatInr(expectedRevenuePaise)}</span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-1.5">
                <span className="font-medium">Expected Profit / Loss (ROI):</span>
                <span className={`font-mono font-bold ${profitColorClass}`}>
                  {expectedProfitPaise > 0 ? '+' : ''}
                  {formatInr(expectedProfitPaise)} ({expectedRoiPct}%)
                </span>
              </div>
              <p className="text-[10px] text-[#9CA3AF]">
                Projection based on unsold stock. Realized profit updates only after completed sales.
              </p>
            </div>

            {batchError ? (
              <p className="flex items-center gap-1.5 text-xs text-red-400">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {batchError}
              </p>
            ) : null}
            {batchSuccess ? (
              <p className="flex items-center gap-1.5 text-xs text-[#22C55E]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {batchSuccess}
              </p>
            ) : null}

            <Button type="submit" variant="primary" size="md" fullWidth disabled={isSubmitting}>
              {isSubmitting ? 'Recording Purchase...' : 'Record Purchase'}
            </Button>
          </form>
        </Card>

        {/* Post-Purchase Damaged Stock & Adjustments */}
        <Card className="p-4 sm:p-5">
          <form onSubmit={handleAdjustSubmit} className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
              <Wrench className="h-4 w-4 text-[#D4AF37]" />
              Damaged Stock &amp; Post-Purchase Adjustments
            </h2>
            <p className="text-[11px] text-[#9CA3AF]">
              Remove damaged or expired stock from sellable inventory and record the accounting loss.
            </p>

            <label className="block text-[11px] font-medium text-[#9CA3AF]">
              Select Product
              <select
                value={adjProductId}
                onChange={(e) => setAdjProductId(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              >
                {activeProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({getAvailableStock(p, batches)} sellable avail)
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                Loss / Adjustment Type
                <select
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as typeof adjType)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                >
                  <option value="damage">Damaged Stock</option>
                  <option value="expired_writeoff">Expired Write-off</option>
                  <option value="missing">Missing / Shrinkage</option>
                  <option value="return">Customer Return (+)</option>
                  <option value="adjustment">Manual Correction (-)</option>
                </select>
              </label>
              <label className="block text-[11px] font-medium text-[#9CA3AF]">
                Quantity (units)
                <input
                  type="number"
                  min="1"
                  required
                  value={adjQty}
                  onChange={(e) => setAdjQty(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
                />
              </label>
            </div>

            <label className="block text-[11px] font-medium text-[#9CA3AF]">
              Reason (optional)
              <input
                value={adjNotes}
                onChange={(e) => setAdjNotes(e.target.value)}
                placeholder="e.g. Torn packet during storage"
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
            </label>

            {adjError ? <p className="text-xs text-red-400">{adjError}</p> : null}
            {adjSuccess ? <p className="text-xs text-[#22C55E]">{adjSuccess}</p> : null}

            <Button type="submit" variant="secondary" size="md" fullWidth>
              Record Stock Adjustment
            </Button>

            {/* Recent Stock Movements */}
            <div className="pt-2">
              <p className="mb-2 text-xs font-semibold text-[#9CA3AF]">
                Recent Inventory Ledger ({movements.length})
              </p>
              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {movements.slice(0, 8).map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-lg bg-[#0B0B0D] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium capitalize text-[#F5F5F5]">
                        {m.movementType.replace('_', ' ')}
                      </span>
                      {m.notes ? (
                        <span className="ml-2 text-[11px] text-[#9CA3AF]">{m.notes}</span>
                      ) : null}
                    </div>
                    <span
                      className={`font-mono font-bold ${
                        m.quantityDelta >= 0 ? 'text-[#22C55E]' : 'text-red-400'
                      }`}
                    >
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};
