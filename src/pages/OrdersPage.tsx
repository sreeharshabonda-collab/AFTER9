import React, { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  MapPin,
  XCircle,
} from 'lucide-react';
import { formatInr } from '../data/mockData';
import { PaymentMethod, SellerOrder, UserProfile } from '../types/marketplace';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CountdownBadge } from '../components/ui/CountdownBadge';
import { EmptyState } from '../components/ui/EmptyState';

interface OrdersPageProps {
  activeUser: UserProfile;
  orders: SellerOrder[];
  getPickupCode: (sellerOrderId: string) => string | null;
  onCancelOrder: (sellerOrderId: string) => void;
  onCompleteOrder: (params: {
    sellerOrderId: string;
    paymentMethod: PaymentMethod;
    pickupCode: string;
    reference?: string;
  }) => Promise<string | null> | string | null;
  onBrowseStores: () => void;
}

export const OrdersPage: React.FC<OrdersPageProps> = ({
  activeUser,
  orders,
  getPickupCode,
  onCancelOrder,
  onCompleteOrder,
  onBrowseStores,
}) => {
  const [verifyingOrderId, setVerifyingOrderId] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [verifyMethod, setVerifyMethod] = useState<PaymentMethod>('upi_pickup');
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const handleSellerSubmit = async (e: React.FormEvent, orderId: string) => {
    e.preventDefault();
    const err = await onCompleteOrder({
      sellerOrderId: orderId,
      paymentMethod: verifyMethod,
      pickupCode: codeInput,
    });
    if (err) {
      setVerifyError(err);
    } else {
      setVerifyError(null);
      setVerifyingOrderId(null);
      setCodeInput('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F5F5F5]">
          {activeUser.role === 'business_seller' ? 'Store Pickup Orders' : 'Your Orders'}
        </h1>
        <p className="mt-1 text-sm text-[#9CA3AF]">
          {activeUser.role === 'business_seller'
            ? 'Verify payment received at pickup and enter the customer’s 4-digit code.'
            : '8-minute server-backed reservation • 7th-minute reminder • ₹0 extra fees.'}
        </p>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No orders yet"
          description="Drag or add snacks into your bag on the Shop tab, then confirm to reserve stock."
          actionLabel="Browse Stores"
          onAction={onBrowseStores}
        />
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const isAssignedSeller = activeUser.id === order.sellerId;
            const isBuyer = activeUser.id === order.customerId;
            const pickupCode = isBuyer ? getPickupCode(order.id) : null;

            return (
              <Card key={order.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[#9CA3AF]">
                        {order.id} • {order.parentOrderId}
                      </span>
                      {order.status === 'completed' ? (
                        <Badge variant="success" dot>
                          Completed
                        </Badge>
                      ) : order.status === 'expired' ? (
                        <Badge variant="danger" dot>
                          Expired
                        </Badge>
                      ) : order.status === 'cancelled' ? (
                        <Badge variant="neutral" dot>
                          Cancelled
                        </Badge>
                      ) : (
                        <Badge variant="gold" dot>
                          Reserved
                        </Badge>
                      )}
                    </div>
                    <h2 className="mt-1.5 font-display text-lg font-bold text-[#F5F5F5]">
                      {order.storeName}
                    </h2>
                    <p className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-[#D4AF37]">
                      <MapPin className="h-4 w-4" />
                      {order.roomNumber}
                    </p>
                  </div>

                  {order.status === 'reserved' ? (
                    <CountdownBadge reservedUntilMs={order.reservedUntilMs} />
                  ) : null}
                </div>

                {order.status === 'reserved' && order.reminderSentAtMs !== null ? (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
                    <BellRing className="h-4 w-4 shrink-0" />
                    <span>7th-minute reminder: Less than 1 minute left before expiry.</span>
                  </div>
                ) : null}

                {/* Ordered Items */}
                <div className="mt-4 space-y-1.5 rounded-xl border border-white/[0.07] bg-[#0B0B0D] p-3.5 text-sm">
                  {order.items.map((item) => (
                    <div key={item.productId} className="flex justify-between gap-2">
                      <span className="text-[#F5F5F5]">
                        {item.name} ({item.packInfo}) × {item.quantity}
                      </span>
                      <span className="font-mono text-[#9CA3AF]">
                        {formatInr(item.lineTotalPaise)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Buyer-only 4-digit Pickup Code */}
                {isBuyer && pickupCode ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4AF37]/25 bg-[#D4AF37]/10 px-4 py-3">
                    <div className="flex items-center gap-2 text-xs text-[#F5F5F5]">
                      <KeyRound className="h-4 w-4 text-[#D4AF37]" />
                      <span>Your single-use 4-digit pickup code</span>
                    </div>
                    <span className="font-mono text-xl font-bold tracking-[0.22em] text-[#D4AF37]">
                      {pickupCode}
                    </span>
                  </div>
                ) : null}

                {/* Footer & Role-gated Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-3.5">
                  <div className="text-sm">
                    <span className="text-[#9CA3AF]">
                      Pay at pickup ({order.paymentMethod === 'cash' ? 'Cash' : 'UPI'}):{' '}
                    </span>
                    <span className="font-mono font-bold text-[#F5F5F5]">
                      {formatInr(order.subtotalPaise)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === 'reserved' && isBuyer ? (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => onCancelOrder(order.id)}
                      >
                        <XCircle className="h-4 w-4" />
                        Cancel Order
                      </Button>
                    ) : null}

                    {order.status === 'reserved' && isAssignedSeller ? (
                      <Button
                        variant="success"
                        size="sm"
                        onClick={() => {
                          setVerifyingOrderId(
                            verifyingOrderId === order.id ? null : order.id
                          );
                          setVerifyError(null);
                          setVerifyMethod(order.paymentMethod);
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Verify Payment &amp; Code
                      </Button>
                    ) : null}
                  </div>
                </div>

                {/* Seller Verification Drawer */}
                {verifyingOrderId === order.id && isAssignedSeller && order.status === 'reserved' ? (
                  <form
                    onSubmit={(e) => handleSellerSubmit(e, order.id)}
                    className="mt-4 space-y-3 rounded-2xl border border-[#22C55E]/30 bg-[#0B0B0D] p-4"
                  >
                    <p className="text-xs font-semibold text-[#F5F5F5]">
                      Seller Handover Verification
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setVerifyMethod('upi_pickup')}
                        className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                          verifyMethod === 'upi_pickup'
                            ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F5F5F5]'
                            : 'border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        UPI Received
                      </button>
                      <button
                        type="button"
                        onClick={() => setVerifyMethod('cash')}
                        className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                          verifyMethod === 'cash'
                            ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#F5F5F5]'
                            : 'border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        Cash Received
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={codeInput}
                        onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="4-digit code"
                        aria-label="Enter 4-digit pickup code"
                        className="h-10 flex-1 rounded-xl border border-white/12 bg-[#19191F] px-3 font-mono text-sm tracking-widest text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
                      />
                      <Button type="submit" variant="success" size="md">
                        Complete Handover
                      </Button>
                    </div>

                    {verifyError ? (
                      <p className="text-xs text-red-400">{verifyError}</p>
                    ) : null}
                  </form>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
