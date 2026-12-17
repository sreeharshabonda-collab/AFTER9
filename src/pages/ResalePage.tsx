import React, { useMemo, useState } from 'react';
import { Bookmark, Repeat, Search, ShieldAlert, Trash2 } from 'lucide-react';
import { formatInr } from '../data/mockData';
import { MarketplaceEngine } from '../services/marketplaceEngine';
import { CasualResaleListing, UserProfile } from '../types/marketplace';
import {
  isSupabaseConfigured,
  resalePlaceOfferInSupabase,
  resaleRemoveListingInSupabase,
  resaleWithdrawOfferInSupabase,
} from '../lib/supabase';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

interface ResalePageProps {
  engine: MarketplaceEngine;
  activeUser: UserProfile;
  onRefresh: () => void;
  onToast: (msg: string) => void;
  onSellItemClick?: () => void;
}

export const ResalePage: React.FC<ResalePageProps> = ({
  engine,
  activeUser,
  onRefresh,
  onToast,
  onSellItemClick,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [conditionFilter, setConditionFilter] = useState<'all' | CasualResaleListing['condition']>('all');
  const [priceFilter, setPriceFilter] = useState<'all' | 'under_500' | '500_plus'>('all');
  const [viewMode, setViewMode] = useState<'browse' | 'saved' | 'my_offers'>('browse');
  const [offerAmounts, setOfferAmounts] = useState<Record<string, string>>({});

  const state = engine.getState();
  const savedIds = state.savedResaleIdsByUser[activeUser.id] ?? [];

  const visibleListings = useMemo(() => {
    return state.casualResaleListings.filter((l) => {
      if (l.approvalStatus !== 'approved' || l.listingStatus !== 'active') return false;
      if (viewMode === 'saved' && !savedIds.includes(l.id)) return false;
      if (categoryFilter !== 'all' && l.category !== categoryFilter) return false;
      if (conditionFilter !== 'all' && l.condition !== conditionFilter) return false;
      if (priceFilter === 'under_500' && l.pricePaise >= 50000) return false;
      if (priceFilter === '500_plus' && l.pricePaise < 50000) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          l.title.toLowerCase().includes(q) ||
          l.description.toLowerCase().includes(q) ||
          l.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state.casualResaleListings, viewMode, savedIds, categoryFilter, conditionFilter, priceFilter, search]);

  const myOffers = state.casualOffers.filter((o) => o.buyerId === activeUser.id);
  const myResaleTxs = state.resaleTransactions.filter((t) => t.buyerId === activeUser.id);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-white/[0.08] bg-[#19191F] p-5">
        <div>
          <Badge variant="gold">One-Time Seller Resale • ₹0 Buyer Fee</Badge>
          <h1 className="mt-2 font-display text-2xl font-bold text-[#F5F5F5]">
            Campus Resale Marketplace
          </h1>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Free campus resale • Instant publish • Direct campus pickup
          </p>
        </div>

        {onSellItemClick ? (
          <Button variant="primary" size="sm" onClick={onSellItemClick}>
            Sell an Item
          </Button>
        ) : null}
      </div>

      {/* View Switcher & Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['browse', 'Recently Approved'],
              ['saved', `Saved (${savedIds.length})`],
              ['my_offers', `My Offers & Pickups (${myOffers.length + myResaleTxs.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewMode(id)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                viewMode === id
                  ? 'bg-[#D4AF37] text-[#0B0B0D] font-semibold'
                  : 'bg-[#19191F] text-[#9CA3AF] border border-white/[0.07]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {viewMode !== 'my_offers' ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search resale..."
                className="h-9 w-full rounded-xl border border-white/10 bg-[#19191F] pl-9 pr-3 text-xs text-[#F5F5F5]"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 rounded-xl border border-white/10 bg-[#19191F] px-3 text-xs text-[#F5F5F5]"
            >
              <option value="all">All Categories</option>
              <option value="electronics">Electronics</option>
              <option value="books">Books</option>
              <option value="accessories">Accessories</option>
              <option value="hostel">Hostel Essentials</option>
            </select>
            <select
              value={conditionFilter}
              onChange={(e) =>
                setConditionFilter(e.target.value as 'all' | CasualResaleListing['condition'])
              }
              className="h-9 rounded-xl border border-white/10 bg-[#19191F] px-3 text-xs text-[#F5F5F5]"
            >
              <option value="all">All Conditions</option>
              <option value="new">New</option>
              <option value="like_new">Like New</option>
              <option value="good">Good</option>
              <option value="fair">Fair</option>
            </select>
            <select
              value={priceFilter}
              onChange={(e) =>
                setPriceFilter(e.target.value as 'all' | 'under_500' | '500_plus')
              }
              className="h-9 rounded-xl border border-white/10 bg-[#19191F] px-3 text-xs text-[#F5F5F5]"
            >
              <option value="all">All Prices</option>
              <option value="under_500">Under ₹500</option>
              <option value="500_plus">₹500 &amp; Above</option>
            </select>
          </div>
        ) : null}
      </div>

      {viewMode === 'my_offers' ? (
        <div className="space-y-4">
          {myResaleTxs.map((tx) => (
            <Card key={tx.id} className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-display text-sm font-bold text-[#F5F5F5]">
                  {tx.listingTitle} ({tx.id})
                </p>
                <Badge variant={tx.status === 'completed' ? 'success' : 'gold'}>
                  {tx.status}
                </Badge>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                Agreed Price: <strong className="text-[#F5F5F5]">{formatInr(tx.finalAgreedPaise)}</strong>{' '}
                (₹0 buyer fee) • Pickup: {tx.pickupLocation} ({tx.pickupAppointment})
              </p>
              {tx.status === 'reserved' ? (
                <div className="flex items-center justify-between rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/25 px-3.5 py-2 text-xs">
                  <span>4-digit pickup code:</span>
                  <span className="font-mono text-base font-bold tracking-widest text-[#D4AF37]">
                    {tx.pickupCode}
                  </span>
                </div>
              ) : null}
            </Card>
          ))}

          {myOffers.map((o) => (
            <Card key={o.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-xs">
              <div>
                <p className="font-semibold text-[#F5F5F5]">
                  Offer {formatInr(o.offeredPaise)}
                  {o.counterPaise ? ` • Countered at ${formatInr(o.counterPaise)}` : ''}
                </p>
                <p className="text-[#9CA3AF]">Status: {o.status}</p>
              </div>
              <div className="flex gap-2">
                {o.status === 'countered' ? (
                  <>
                    <Button
                      variant="success"
                      size="sm"
                      onClick={() => {
                        engine.respondToCounterOffer({
                          buyerId: activeUser.id,
                          offerId: o.id,
                          decision: 'accepted',
                        });
                        onRefresh();
                        onToast('Counteroffer accepted! Pickup code issued.');
                      }}
                    >
                      Accept Counter
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        engine.respondToCounterOffer({
                          buyerId: activeUser.id,
                          offerId: o.id,
                          decision: 'rejected',
                        });
                        onRefresh();
                      }}
                    >
                      Reject
                    </Button>
                  </>
                ) : null}
                {(o.status === 'pending' || o.status === 'countered') ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      try {
                        if (isSupabaseConfigured) {
                          const res = await resaleWithdrawOfferInSupabase(o.id);
                          if (res.error) {
                            onToast(res.error);
                            return;
                          }
                        }
                        engine.withdrawCasualOffer(activeUser.id, o.id);
                        onRefresh();
                        onToast('Offer withdrawn');
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Withdraw failed');
                      }
                    }}
                  >
                    Withdraw
                  </Button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      ) : visibleListings.length === 0 ? (
        <Card className="p-8 text-center">
          <Repeat className="mx-auto h-7 w-7 text-[#D4AF37]" />
          <p className="mt-2 font-display text-sm font-semibold text-[#F5F5F5]">
            No approved resale products available
          </p>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Approved one-time seller listings will appear here.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {visibleListings.map((l) => {
            const isSaved = savedIds.includes(l.id);
            const canRemove =
              l.sellerId === activeUser.id || activeUser.role === 'super_admin';
            return (
              <Card key={l.id} className="p-4 space-y-3">
                {l.imageSrc ? (
                  <img
                    src={l.imageSrc}
                    alt={l.title}
                    className="h-44 w-full rounded-xl object-cover border border-white/[0.06]"
                  />
                ) : null}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="neutral">{l.condition.replace('_', ' ')}</Badge>
                      <Badge variant="gold">{l.pricingMode}</Badge>
                    </div>
                    <h3 className="mt-2 font-display text-base font-bold text-[#F5F5F5]">
                      {l.title}
                    </h3>
                    <p className="text-xs text-[#9CA3AF]">
                      {l.sellerName} • {l.pickupZone}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-mono text-lg font-bold text-[#D4AF37]">
                      {formatInr(l.pricePaise)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        engine.toggleSaveResaleListing(activeUser.id, l.id);
                        onRefresh();
                      }}
                      aria-label="Save item"
                      className={`p-1 rounded cursor-pointer ${isSaved ? 'text-[#D4AF37]' : 'text-[#9CA3AF]'}`}
                    >
                      <Bookmark className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <p className="text-xs text-[#9CA3AF]">
                  Defects: <span className="text-[#F5F5F5]">{l.defectDisclosure}</span> • Missing:{' '}
                  <span className="text-[#F5F5F5]">{l.missingAccessories}</span>
                </p>

                {activeUser.id !== l.sellerId ? (
                  <div className="space-y-2 border-t border-white/[0.06] pt-3">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          try {
                            const tx = engine.buyNowCasualListing({
                              buyerId: activeUser.id,
                              listingId: l.id,
                              paymentMethod: 'upi_pickup',
                            });
                            onRefresh();
                            onToast(`Reserved! Pickup code: ${tx.pickupCode}`);
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Buy failed');
                          }
                        }}
                      >
                        Buy Now ({formatInr(l.pricePaise)})
                      </Button>

                      {l.pricingMode === 'negotiable' ? (
                        <>
                          <input
                            type="number"
                            min="1"
                            value={offerAmounts[l.id] ?? ''}
                            onChange={(e) =>
                              setOfferAmounts((p) => ({ ...p, [l.id]: e.target.value }))
                            }
                            placeholder="Offer ₹"
                            className="h-8 w-24 rounded-xl border border-white/10 bg-[#0B0B0D] px-2.5 font-mono text-xs text-[#F5F5F5]"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              try {
                                const offeredPaise = Math.round((Number(offerAmounts[l.id]) || 0) * 100);
                                if (isSupabaseConfigured) {
                                  const res = await resalePlaceOfferInSupabase(l.id, offeredPaise);
                                  if (res.error) {
                                    onToast(res.error);
                                    return;
                                  }
                                }
                                engine.makeCasualOffer({
                                  buyerId: activeUser.id,
                                  listingId: l.id,
                                  offeredPaise,
                                });
                                onRefresh();
                                onToast('Offer submitted');
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Offer failed');
                              }
                            }}
                          >
                            Offer
                          </Button>
                        </>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => {
                          engine.fileComplaint({
                            reporterId: activeUser.id,
                            targetType: 'resale_listing',
                            targetId: l.id,
                            reason: 'Reported from Resale Marketplace',
                          });
                          onToast('Listing reported to Super Admin');
                        }}
                        className="ml-auto inline-flex items-center gap-1 text-[11px] text-[#9CA3AF] hover:text-red-400 cursor-pointer"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Report
                      </button>
                    </div>
                  </div>
                ) : null}
                {canRemove ? (
                  <div className="flex justify-end border-t border-white/[0.06] pt-2.5">
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={async () => {
                        try {
                          if (isSupabaseConfigured) {
                            const res = await resaleRemoveListingInSupabase(l.id);
                            if (res.error) {
                              onToast(res.error);
                              return;
                            }
                          }
                          engine.removeCasualListing(activeUser.id, l.id);
                          onRefresh();
                          onToast('Listing removed');
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Remove failed');
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove Listing
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
