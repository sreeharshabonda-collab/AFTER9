import React, { useState } from 'react';
import { BellRing, CheckCircle2, ClipboardList } from 'lucide-react';
import { formatInr } from '../../data/mockData';
import { PaymentMethod, SellerOrder } from '../../types/marketplace';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { CountdownBadge } from '../ui/CountdownBadge';
import { EmptyState } from '../ui/EmptyState';

interface SellerOrdersTabProps {
  orders: SellerOrder[];
  onCompleteOrder: (params: {
    sellerOrderId: string;
    paymentMethod: PaymentMethod;
    pickupCode: string;
  }) => Promise<string | null> | string | null;
}

export const SellerOrdersTab: React.FC<SellerOrdersTabProps> = ({
  orders,
  onCompleteOrder,
}) => {
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('upi_pickup');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent, orderId: string) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const err = await onCompleteOrder({
        sellerOrderId: orderId,
        paymentMethod: method,
        pickupCode: code,
      });
      if (err) {
        setError(err);
      } else {
        setError(null);
        setVerifyingId(null);
        setCode('');
      }
    } finally {
      window.setTimeout(() => setIsSubmitting(false), 450);
    }
  };

  if (orders.length === 0) {
    return (
      <EmptyState
        icon={<ClipboardList className="h-6 w-6" />}
        title="No store orders yet"
        description="Incoming 8-minute customer reservations will appear here in real time."
      />
    );
  }

  return (
    <div className="space-y-4">
      {orders.map((order) => (
        <Card key={order.id} className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold text-[#F5F5F5]">{order.id}</span>
                {order.status === 'completed' ? (
                  <Badge variant="success" dot>
                    Paid &amp; Completed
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
                    Pay at Pickup ({order.paymentMethod === 'cash' ? 'Cash' : 'UPI'})
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-[11px] text-[#9CA3AF]">
                Created {new Date(order.createdAtMs).toLocaleTimeString()}
              </p>
            </div>

            {order.status === 'reserved' ? (
              <CountdownBadge reservedUntilMs={order.reservedUntilMs} />
            ) : null}
          </div>

          {order.status === 'reserved' && order.reminderSentAtMs !== null ? (
            <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-300">
              <BellRing className="h-3.5 w-3.5" />
              <span>7-minute pickup reminder sent to customer</span>
            </div>
          ) : null}

          <div className="mt-3 space-y-1 rounded-xl border border-white/[0.06] bg-[#0B0B0D] p-3 text-xs">
            {order.items.map((item) => (
              <div key={item.productId} className="flex justify-between">
                <span className="text-[#F5F5F5]">
                  {item.name} ({item.packInfo}) × {item.quantity}
                </span>
                <span className="font-mono text-[#9CA3AF]">{formatInr(item.lineTotalPaise)}</span>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-3">
            <span className="text-sm font-semibold text-[#F5F5F5]">
              Total: <span className="font-mono text-[#D4AF37]">{formatInr(order.subtotalPaise)}</span>
            </span>

            {order.status === 'reserved' ? (
              <Button
                variant="success"
                size="sm"
                onClick={() => {
                  setVerifyingId(verifyingId === order.id ? null : order.id);
                  setMethod(order.paymentMethod);
                  setError(null);
                }}
              >
                <CheckCircle2 className="h-4 w-4" />
                Verify &amp; Complete
              </Button>
            ) : null}
          </div>

          {verifyingId === order.id && order.status === 'reserved' ? (
            <form
              onSubmit={(e) => handleSubmit(e, order.id)}
              className="mt-3 space-y-3 rounded-2xl border border-[#22C55E]/30 bg-[#0B0B0D] p-3.5"
            >
              <p className="text-xs font-medium text-[#F5F5F5]">
                1. Verify actual payment received • 2. Enter 4-digit pickup code
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMethod('upi_pickup')}
                  className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                    method === 'upi_pickup'
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F5F5F5]'
                      : 'border-white/10 text-[#9CA3AF]'
                  }`}
                >
                  UPI Received
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('cash')}
                  className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                    method === 'cash'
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
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="4-digit code"
                  className="h-10 flex-1 rounded-xl border border-white/12 bg-[#19191F] px-3 font-mono text-sm tracking-widest text-[#F5F5F5]"
                />
                <Button type="submit" variant="success" size="md" disabled={isSubmitting}>
                  {isSubmitting ? 'Verifying...' : 'Confirm Handover'}
                </Button>
              </div>
              {error ? <p className="text-xs text-red-400">{error}</p> : null}
            </form>
          ) : null}
        </Card>
      ))}
    </div>
  );
};
