import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Plus, Receipt, Repeat, Trash2, XCircle } from 'lucide-react';
import { formatInr } from '../data/mockData';
import { MarketplaceEngine, calculateOneTimeSellerFeePaise } from '../services/marketplaceEngine';
import { CasualResaleListing, PaymentMethod, UserProfile } from '../types/marketplace';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

interface OneTimeSellerDashboardProps {
  engine: MarketplaceEngine;
  seller: UserProfile;
  onRefresh: () => void;
  onToast: (msg: string) => void;
}

export const OneTimeSellerDashboard: React.FC<OneTimeSellerDashboardProps> = ({
  engine,
  seller,
  onRefresh,
  onToast,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('electronics');
  const [condition, setCondition] = useState<CasualResaleListing['condition']>('like_new');
  const [defects, setDefects] = useState('None');
  const [missingAcc, setMissingAcc] = useState('None');
  const [pricingMode, setPricingMode] = useState<'fixed' | 'negotiable'>('negotiable');
  const [priceInr, setPriceInr] = useState('650');
  const [pickupZone, setPickupZone] = useState('Main Library Porch');
  const [counterInr, setCounterInr] = useState<Record<string, string>>({});
  const [pickupCodeInput, setPickupCodeInput] = useState<Record<string, string>>({});
  const [verifyMethod, setVerifyMethod] = useState<PaymentMethod>('upi_pickup');
  const [error, setError] = useState<string | null>(null);

  const state = engine.getState();
  const myListings = state.casualResaleListings.filter((l) => l.sellerId === seller.id);
  const currentListing = myListings.find(
    (l) =>
      (l.listingStatus === 'active' || l.listingStatus === 'reserved') &&
      l.approvalStatus !== 'rejected'
  );
  const myOffers = currentListing
    ? state.casualOffers.filter((o) => o.listingId === currentListing.id)
    : [];
  const myTransactions = state.resaleTransactions.filter((t) => t.sellerId === seller.id);
  const activeTx = myTransactions.find((t) => t.status === 'reserved');
  const myFeeRecords = state.oneTimeFeeRecords.filter((f) => f.sellerId === seller.id);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = engine.createCasualListing({
        sellerId: seller.id,
        title,
        description,
        category,
        condition,
        defectDisclosure: defects,
        missingAccessories: missingAcc,
        pricingMode,
        pricePaise: Math.round((Number(priceInr) || 0) * 100),
        pickupZone,
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setError(null);
      onRefresh();
      onToast(
        created.approvalStatus === 'approved'
          ? 'Listing published immediately (< ₹500, ₹0 fee)'
          : 'Listing submitted for Super Admin approval (≥ ₹500)'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create listing');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#19191F] p-5">
        <div>
          <Badge variant="gold">One-Time Seller Dashboard</Badge>
          <h1 className="mt-2 font-display text-xl font-bold text-[#F5F5F5]">
            Your Resale Workspace
          </h1>
          <p className="mt-0.5 text-xs text-[#9CA3AF]">
            Free below ₹500 • Fixed ₹19 fee on completed sales of ₹500+ • Max 1 active listing
          </p>
        </div>
        {!currentListing ? (
          <Button variant="primary" size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" />
            Create Listing
          </Button>
        ) : null}
      </div>

      {showCreate && !currentListing ? (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="space-y-3">
            <h2 className="font-display text-sm font-bold text-[#F5F5F5]">
              New One-Time Listing (Requires Admin Approval)
            </h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Product title (e.g. Casio fx-991CW)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
              <input
                required
                type="number"
                min="1"
                value={priceInr}
                onChange={(e) => setPriceInr(e.target.value)}
                placeholder="Price (₹)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="electronics">Electronics &amp; Calculators</option>
                <option value="books">Used Textbooks</option>
                <option value="accessories">Bags &amp; Accessories</option>
                <option value="hostel">Hostel Essentials</option>
              </select>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as CasualResaleListing['condition'])}
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="new">New</option>
                <option value="like_new">Like New</option>
                <option value="good">Good</option>
                <option value="fair">Fair</option>
              </select>
              <select
                value={pricingMode}
                onChange={(e) => setPricingMode(e.target.value as 'fixed' | 'negotiable')}
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="negotiable">Negotiable (Accept Offers)</option>
                <option value="fixed">Fixed Price</option>
              </select>
              <input
                required
                value={pickupZone}
                onChange={(e) => setPickupZone(e.target.value)}
                placeholder="Campus pickup zone"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                value={defects}
                onChange={(e) => setDefects(e.target.value)}
                placeholder="Disclosed defects (or None)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
              <input
                value={missingAcc}
                onChange={(e) => setMissingAcc(e.target.value)}
                placeholder="Missing accessories (or None)"
                className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
            </div>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description"
              className="h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
            />
            {error ? <p className="text-xs text-red-400">{error}</p> : null}
            <Button type="submit" variant="primary" size="sm">
              Submit for Admin Approval
            </Button>
          </form>
        </Card>
      ) : null}

      {/* Current Active Listing */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
            <Repeat className="h-4 w-4 text-[#D4AF37]" />
            Current Active Listing
          </h2>
          {currentListing ? (
            <Badge variant={currentListing.approvalStatus === 'approved' ? 'success' : 'warning'}>
              {currentListing.approvalStatus} • {currentListing.listingStatus}
            </Badge>
          ) : null}
        </div>

        {!currentListing ? (
          <p className="text-xs text-[#9CA3AF]">
            No active listing. You can publish 1 item at a time after admin approval.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0B0B0D] p-3.5">
              <div>
                <p className="font-display text-base font-bold text-[#F5F5F5]">
                  {currentListing.title}
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  {formatInr(currentListing.pricePaise)} • {currentListing.condition.replace('_', ' ')} •{' '}
                  {currentListing.pickupZone}
                </p>
              </div>
              {currentListing.listingStatus === 'active' ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    engine.withdrawCasualListing(seller.id, currentListing.id);
                    onRefresh();
                    onToast('Listing withdrawn');
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Withdraw
                </Button>
              ) : null}
            </div>

            {/* Offers & Counteroffers with Fee Preview */}
            {myOffers.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#9CA3AF]">
                  Received Offers ({myOffers.length})
                </p>
                {myOffers.map((o) => {
                  const previewFee = calculateOneTimeSellerFeePaise(o.offeredPaise);
                  return (
                    <div
                      key={o.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0B0B0D] p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#F5F5F5]">
                          {o.buyerName} offered {formatInr(o.offeredPaise)}
                        </p>
                        <p className="text-[11px] text-[#9CA3AF]">
                          Status: {o.status} • Applicable seller fee if accepted:{' '}
                          <strong className={previewFee > 0 ? 'text-[#D4AF37]' : 'text-[#22C55E]'}>
                            {formatInr(previewFee)}
                          </strong>
                        </p>
                      </div>

                      {o.status === 'pending' ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            variant="success"
                            size="sm"
                            onClick={() => {
                              engine.respondCasualOffer({
                                sellerId: seller.id,
                                offerId: o.id,
                                decision: 'accepted',
                              });
                              onRefresh();
                              onToast('Offer accepted! Item reserved for pickup.');
                            }}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Accept
                          </Button>
                          <input
                            type="number"
                            value={counterInr[o.id] ?? ''}
                            onChange={(e) =>
                              setCounterInr((p) => ({ ...p, [o.id]: e.target.value }))
                            }
                            placeholder="Counter ₹"
                            className="h-8 w-20 rounded-lg border border-white/10 bg-[#19191F] px-2 font-mono text-xs"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              try {
                                engine.respondCasualOffer({
                                  sellerId: seller.id,
                                  offerId: o.id,
                                  decision: 'countered',
                                  counterPaise: Math.round((Number(counterInr[o.id]) || 0) * 100),
                                });
                                onRefresh();
                                onToast('Counteroffer sent');
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Counter failed');
                              }
                            }}
                          >
                            Counter
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              engine.respondCasualOffer({
                                sellerId: seller.id,
                                offerId: o.id,
                                decision: 'rejected',
                              });
                              onRefresh();
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </Card>

      {/* Active Resale Handover Verification */}
      {activeTx ? (
        <Card className="border-[#D4AF37]/35 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
              <KeyRound className="h-4 w-4 text-[#D4AF37]" />
              Verify Pickup &amp; Complete Sale ({activeTx.id})
            </h2>
            <Badge variant="gold">{formatInr(activeTx.finalAgreedPaise)}</Badge>
          </div>
          <p className="text-xs text-[#9CA3AF]">
            Pickup: {activeTx.pickupLocation} ({activeTx.pickupAppointment}) • Fee on completion:{' '}
            <strong className="text-[#D4AF37]">
              {formatInr(calculateOneTimeSellerFeePaise(activeTx.finalAgreedPaise))}
            </strong>
          </p>
          <div className="flex flex-wrap gap-2">
            <select
              value={verifyMethod}
              onChange={(e) => setVerifyMethod(e.target.value as PaymentMethod)}
              className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-2.5 text-xs text-[#F5F5F5]"
            >
              <option value="upi_pickup">UPI Received</option>
              <option value="cash">Cash Received</option>
            </select>
            <input
              maxLength={4}
              value={pickupCodeInput[activeTx.id] ?? ''}
              onChange={(e) =>
                setPickupCodeInput((p) => ({
                  ...p,
                  [activeTx.id]: e.target.value.replace(/\D/g, ''),
                }))
              }
              placeholder="4-digit code"
              className="h-9 w-32 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-xs tracking-widest text-[#F5F5F5]"
            />
            <Button
              variant="success"
              size="sm"
              onClick={() => {
                try {
                  engine.completeResaleTransaction({
                    sellerId: seller.id,
                    transactionId: activeTx.id,
                    paymentMethod: verifyMethod,
                    pickupCode: pickupCodeInput[activeTx.id] ?? '',
                  });
                  onRefresh();
                  onToast('Sale completed!');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Verification failed');
                }
              }}
            >
              Complete Sale
            </Button>
          </div>
        </Card>
      ) : null}

      {/* One-Time Seller ₹19 Fee Records & Receipts */}
      <Card className="p-5 space-y-3">
        <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#F5F5F5]">
          <Receipt className="h-4 w-4 text-[#D4AF37]" />
          Completed Sales &amp; ₹19 Fee Status ({myFeeRecords.length})
        </h2>
        {myFeeRecords.length === 0 ? (
          <p className="text-xs text-[#9CA3AF]">No completed resale transactions yet.</p>
        ) : (
          <div className="space-y-2">
            {myFeeRecords.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B0B0D] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#F5F5F5]">
                    Tx {f.transactionId} • Sale: {formatInr(f.finalSellingPricePaise)}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Fee: <strong className="text-[#D4AF37]">{formatInr(f.feePaise)}</strong> •
                    Status: {f.paymentStatus.replace('_', ' ')}
                    {f.receiptReference ? ` • Receipt: ${f.receiptReference}` : ''}
                  </p>
                </div>
                {f.paymentStatus === 'pending_payment' ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      engine.submitOneTimeFeePayment({
                        sellerId: seller.id,
                        feeRecordId: f.id,
                        paymentMethod: 'upi_pickup',
                      });
                      onRefresh();
                      onToast('₹19 fee submitted for Super Admin verification');
                    }}
                  >
                    Submit ₹19 Fee
                  </Button>
                ) : (
                  <Badge variant={f.feePaise === 0 || f.paymentStatus === 'verified' ? 'success' : 'warning'}>
                    {f.feePaise === 0 ? 'Free (< ₹500)' : f.paymentStatus}
                  </Badge>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
