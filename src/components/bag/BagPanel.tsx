import React, { useMemo, useState } from 'react';
import { Banknote, Minus, Plus, QrCode, ShieldCheck, Timer, Trash2 } from 'lucide-react';
import { formatInr, getAvailableStock } from '../../data/mockData';
import { CartItem, PaymentMethod, Product, Store } from '../../types/marketplace';
import { TransparentShoppingBag } from './TransparentShoppingBag';
import { Button } from '../ui/Button';

interface BagPanelProps {
  cart: CartItem[];
  products: Product[];
  stores: Store[];
  isDropTargetActive: boolean;
  dropPulseKey: number;
  bagRef?: React.RefObject<HTMLDivElement | null>;
  openingRef?: React.RefObject<HTMLDivElement | null>;
  isVerifiedStudent: boolean;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onConfirmOrder: (paymentMethod: PaymentMethod) => void;
}

export const BagPanel: React.FC<BagPanelProps> = ({
  cart,
  products,
  stores,
  isDropTargetActive,
  dropPulseKey,
  bagRef,
  openingRef,
  isVerifiedStudent,
  onUpdateQty,
  onRemoveItem,
  onConfirmOrder,
}) => {
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi_pickup');
  const [isConfirming, setIsConfirming] = useState(false);

  const groupedByStore = useMemo(() => {
    return stores
      .map((store) => {
        const items = cart
          .map((ci) => {
            const product = products.find((p) => p.id === ci.productId && p.storeId === store.id);
            if (!product) return null;
            return { product, quantity: ci.quantity };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const subtotalPaise = items.reduce(
          (sum, item) => sum + item.product.pricePaise * item.quantity,
          0
        );
        return { store, items, subtotalPaise };
      })
      .filter((g) => g.items.length > 0);
  }, [cart, products, stores]);

  const totalCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  const totalPaise = groupedByStore.reduce((sum, g) => sum + g.subtotalPaise, 0);

  const handleConfirmClick = () => {
    if (isConfirming) return;
    setIsConfirming(true);
    try {
      onConfirmOrder(paymentMethod);
    } finally {
      window.setTimeout(() => setIsConfirming(false), 450);
    }
  };

  return (
    <div className="flex flex-col rounded-3xl border border-white/[0.08] bg-[#19191F]/90 p-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-base font-bold text-[#F5F5F5]">Your Bag</h2>
          <p className="text-[11px] text-[#9CA3AF]">
            {totalCount === 0
              ? 'Empty • Zero buyer fees'
              : `${totalCount} ${totalCount === 1 ? 'packet' : 'packets'} • ₹0 extra fee`}
          </p>
        </div>
        <span className="font-mono text-base font-bold text-[#D4AF37]">
          {formatInr(totalPaise)}
        </span>
      </div>

      {/* Layered Photorealistic Transparent Bag */}
      <div className="my-2">
        <TransparentShoppingBag
          cart={cart}
          products={products}
          isDropTargetActive={isDropTargetActive}
          dropPulseKey={dropPulseKey}
          bagRef={bagRef}
          openingRef={openingRef}
        />
      </div>

      {/* Grouped by Seller Store */}
      {groupedByStore.length > 0 ? (
        <div className="mt-2 space-y-3 border-t border-white/[0.08] pt-3">
          <div className="max-h-56 space-y-3 overflow-y-auto pr-1">
            {groupedByStore.map(({ store, items, subtotalPaise }) => (
              <div
                key={store.id}
                className="space-y-1.5 rounded-2xl border border-white/[0.07] bg-[#0B0B0D]/75 p-2.5"
              >
                <div className="flex items-center justify-between px-1 text-[11px]">
                  <span className="font-semibold text-[#D4AF37]">
                    {store.name}
                    {isVerifiedStudent ? ` • ${store.roomNumber}` : ''}
                  </span>
                  <span className="font-mono font-semibold text-[#F5F5F5]">
                    {formatInr(subtotalPaise)}
                  </span>
                </div>

                {items.map(({ product, quantity }) => {
                  const avail = getAvailableStock(product);
                  return (
                    <div
                      key={product.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#19191F]/80 px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#F5F5F5]">
                          {product.name}
                        </p>
                        <p className="text-[10px] text-[#9CA3AF]">
                          {product.packInfo} • {formatInr(product.pricePaise)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(product.id, -1)}
                          aria-label={`Decrease ${product.name}`}
                          className="flex h-6 w-6 items-center justify-center rounded-md border border-white/12 bg-[#0B0B0D] text-[#F5F5F5] hover:border-[#D4AF37]/50 cursor-pointer"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center font-mono text-xs font-semibold">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          disabled={quantity >= avail}
                          onClick={() => onUpdateQty(product.id, 1)}
                          aria-label={`Increase ${product.name}`}
                          className="flex h-6 w-6 items-center justify-center rounded-md border border-white/12 bg-[#0B0B0D] text-[#F5F5F5] hover:border-[#D4AF37]/50 disabled:opacity-35 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(product.id)}
                          aria-label={`Remove ${product.name}`}
                          className="ml-1 rounded-md p-1 text-[#9CA3AF] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {groupedByStore.length > 1 ? (
            <p className="rounded-xl border border-[#D4AF37]/25 bg-[#D4AF37]/10 px-3 py-2 text-[11px] text-[#F5F5F5]">
              Creates {groupedByStore.length} separate seller orders with independent 4-digit
              pickup codes.
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPaymentMethod('upi_pickup')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-[11px] font-medium cursor-pointer transition-colors ${
                paymentMethod === 'upi_pickup'
                  ? 'border-[#D4AF37] bg-[#D4AF37]/12 text-[#F5F5F5]'
                  : 'border-white/[0.08] bg-[#0B0B0D] text-[#9CA3AF]'
              }`}
            >
              <QrCode className="h-3.5 w-3.5 text-[#D4AF37]" />
              UPI at pickup
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('cash')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-[11px] font-medium cursor-pointer transition-colors ${
                paymentMethod === 'cash'
                  ? 'border-[#D4AF37] bg-[#D4AF37]/12 text-[#F5F5F5]'
                  : 'border-white/[0.08] bg-[#0B0B0D] text-[#9CA3AF]'
              }`}
            >
              <Banknote className="h-3.5 w-3.5 text-[#22C55E]" />
              Cash at pickup
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[#9CA3AF]">
            <Timer className="h-3.5 w-3.5 text-[#D4AF37] shrink-0" />
            <span>Bag does not lock stock. Stock reserves for 8m on confirm.</span>
          </div>

          <Button
            variant="primary"
            size="lg"
            fullWidth
            loading={isConfirming}
            disabled={!isVerifiedStudent}
            onClick={handleConfirmClick}
          >
            <ShieldCheck className="h-4 w-4" />
            {isVerifiedStudent
              ? `Confirm & Reserve (${formatInr(totalPaise)})`
              : 'Verify Student ID to Confirm'}
          </Button>
        </div>
      ) : null}
    </div>
  );
};
