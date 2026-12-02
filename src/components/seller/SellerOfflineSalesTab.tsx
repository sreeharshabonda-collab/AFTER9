import React, { useState } from 'react';
import { Banknote, CheckCircle2, UserCheck } from 'lucide-react';
import { formatInr, getAvailableStock } from '../../data/mockData';
import {
  InventoryBatch,
  OfflineReceivable,
  OfflineSale,
  PaymentMethod,
  Product,
} from '../../types/marketplace';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface SellerOfflineSalesTabProps {
  products: Product[];
  batches: InventoryBatch[];
  offlineSales: OfflineSale[];
  receivables: OfflineReceivable[];
  onRecordOfflineSale: (params: {
    productId: string;
    quantity: number;
    unitPricePaise: number;
    paymentMethod: PaymentMethod;
    isPaid: boolean;
    customerLabel?: string;
    notes?: string;
  }) => string | null;
  onMarkPaid: (saleId: string) => void;
  onAddReceivable: (params: {
    customerIdentifier: string;
    originalDate: string;
    originalAmountPaise: number;
    notes?: string;
  }) => string | null;
  onRecordRepayment: (params: {
    receivableId: string;
    amountPaise: number;
    paymentMethod: PaymentMethod;
    notes?: string;
  }) => string | null;
}

export const SellerOfflineSalesTab: React.FC<SellerOfflineSalesTabProps> = ({
  products,
  batches,
  offlineSales,
  receivables,
  onRecordOfflineSale,
  onMarkPaid,
  onAddReceivable,
  onRecordRepayment,
}) => {
  const activeProducts = products.filter((p) => !p.isArchived);
  const [productId, setProductId] = useState(activeProducts[0]?.id ?? '');
  const selectedProd = activeProducts.find((p) => p.id === productId);

  const [quantity, setQuantity] = useState('1');
  const [priceInr, setPriceInr] = useState(
    selectedProd ? String(selectedProd.pricePaise / 100) : '25'
  );
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [isPaid, setIsPaid] = useState(true);
  const [customerLabel, setCustomerLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Appu / Existing Offline Receivables
  const [appuCustomer, setAppuCustomer] = useState('');
  const [appuAmountInr, setAppuAmountInr] = useState('');
  const [appuNotes, setAppuNotes] = useState('');
  const [appuError, setAppuError] = useState<string | null>(null);
  const [repayAmountInr, setRepayAmountInr] = useState<Record<string, string>>({});

  const handleProductChange = (nextId: string) => {
    setProductId(nextId);
    const prod = activeProducts.find((p) => p.id === nextId);
    if (prod) setPriceInr(String(prod.pricePaise / 100));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = onRecordOfflineSale({
      productId,
      quantity: Number(quantity),
      unitPricePaise: Math.round(Number(priceInr) * 100),
      paymentMethod: method,
      isPaid,
      customerLabel,
      notes,
    });
    if (err) {
      setError(err);
    } else {
      setError(null);
      setQuantity('1');
      setCustomerLabel('');
      setNotes('');
    }
  };

  const handleAppuSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = onAddReceivable({
      customerIdentifier: appuCustomer,
      originalDate: new Date().toISOString().slice(0, 10),
      originalAmountPaise: Math.round((Number(appuAmountInr) || 0) * 100),
      notes: appuNotes,
    });
    if (err) {
      setAppuError(err);
    } else {
      setAppuError(null);
      setAppuCustomer('');
      setAppuAmountInr('');
      setAppuNotes('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-4 sm:p-5">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
                <Banknote className="h-4 w-4 text-[#22C55E]" />
                Record Direct Offline Sale
              </h2>
              <Badge variant="success">0% Commission</Badge>
            </div>

            <select
              value={productId}
              onChange={(e) => handleProductChange(e.target.value)}
              className="h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
            >
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {getAvailableStock(p, batches)} avail ({p.reservedStock} held)
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="number"
                min="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Quantity"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
              />
              <input
                type="number"
                min="1"
                step="0.5"
                value={priceInr}
                onChange={(e) => setPriceInr(e.target.value)}
                placeholder="Unit price (₹)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMethod('cash')}
                className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                  method === 'cash'
                    ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#F5F5F5]'
                    : 'border-white/10 text-[#9CA3AF]'
                }`}
              >
                Cash
              </button>
              <button
                type="button"
                onClick={() => setMethod('upi_pickup')}
                className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                  method === 'upi_pickup'
                    ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F5F5F5]'
                    : 'border-white/10 text-[#9CA3AF]'
                }`}
              >
                UPI
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#F5F5F5]">
              <input
                type="checkbox"
                checked={!isPaid}
                onChange={(e) => setIsPaid(!e.target.checked)}
              />
              Unpaid offline sale
            </label>

            <input
              value={customerLabel}
              onChange={(e) => setCustomerLabel(e.target.value)}
              placeholder="Private buyer note (optional)"
              className="h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
            />
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes (optional)"
              className="h-9 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
            />

            {error ? <p className="text-xs text-red-400">{error}</p> : null}

            <Button type="submit" variant="primary" size="md" fullWidth>
              Record Offline Sale
            </Button>
          </form>
        </Card>

        <Card className="p-4 sm:p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-[#F5F5F5]">
            Offline Sales ({offlineSales.length})
          </h2>
          {offlineSales.length === 0 ? (
            <p className="text-xs text-[#9CA3AF]">No offline sales recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {offlineSales.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0B0B0D] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#F5F5F5]">
                      {s.productNameSnapshot} × {s.quantity}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">
                      {s.paymentMethod === 'cash' ? 'Cash' : 'UPI'}
                      {s.customerLabel ? ` • ${s.customerLabel}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#D4AF37]">
                      {formatInr(s.totalPaise)}
                    </span>
                    {s.isPaid ? (
                      <Badge variant="success">Paid</Badge>
                    ) : (
                      <Button variant="secondary" size="sm" onClick={() => onMarkPaid(s.id)}>
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" />
                        Mark Paid
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Private Existing Offline Receivables (Appu) */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
              <UserCheck className="h-4 w-4 text-[#D4AF37]" />
              Existing Offline Receivables (Appu — Private)
            </h2>
            <p className="text-[11px] text-[#9CA3AF]">
              Repayments reduce outstanding balance without double-counting original sale revenue.
            </p>
          </div>
          <Badge variant="neutral">Private to Store Owner</Badge>
        </div>

        <form onSubmit={handleAppuSubmit} className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
          <input
            required
            value={appuCustomer}
            onChange={(e) => setAppuCustomer(e.target.value)}
            placeholder="Minimal customer label"
            className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
          />
          <input
            required
            type="number"
            min="1"
            step="0.5"
            value={appuAmountInr}
            onChange={(e) => setAppuAmountInr(e.target.value)}
            placeholder="Original amount (₹)"
            className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-xs text-[#F5F5F5]"
          />
          <input
            value={appuNotes}
            onChange={(e) => setAppuNotes(e.target.value)}
            placeholder="Private note (optional)"
            className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
          />
          <Button type="submit" variant="secondary" size="md">
            Add Receivable
          </Button>
        </form>
        {appuError ? <p className="text-xs text-red-400">{appuError}</p> : null}

        <div className="space-y-2">
          {receivables.map((r) => {
            const outstanding = Math.max(0, r.originalAmountPaise - r.amountReceivedPaise);
            return (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0B0B0D] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#F5F5F5]">{r.customerIdentifier}</p>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Orig: {formatInr(r.originalAmountPaise)} • Recv:{' '}
                    {formatInr(r.amountReceivedPaise)} •{' '}
                    <span className="text-[#D4AF37]">
                      Outstanding: {formatInr(outstanding)}
                    </span>
                  </p>
                </div>

                {outstanding > 0 ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      step="0.5"
                      value={repayAmountInr[r.id] ?? ''}
                      onChange={(e) =>
                        setRepayAmountInr((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="₹"
                      className="h-8 w-20 rounded-lg border border-white/12 bg-[#19191F] px-2 font-mono text-xs text-[#F5F5F5]"
                    />
                    <Button
                      variant="success"
                      size="sm"
                      onClick={() => {
                        const paise = Math.round(
                          (Number(repayAmountInr[r.id]) || 0) * 100
                        );
                        const err = onRecordRepayment({
                          receivableId: r.id,
                          amountPaise: paise,
                          paymentMethod: 'cash',
                        });
                        if (err) setAppuError(err);
                      }}
                    >
                      Cash Repay
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const paise = Math.round(
                          (Number(repayAmountInr[r.id]) || 0) * 100
                        );
                        const err = onRecordRepayment({
                          receivableId: r.id,
                          amountPaise: paise,
                          paymentMethod: 'upi_pickup',
                        });
                        if (err) setAppuError(err);
                      }}
                    >
                      UPI Repay
                    </Button>
                  </div>
                ) : (
                  <Badge variant="success">Settled ({r.settlementDate})</Badge>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
};
