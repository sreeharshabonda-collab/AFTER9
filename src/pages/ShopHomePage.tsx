import React from 'react';
import { Lock, MapPin } from 'lucide-react';
import { CartItem, PaymentMethod, Product, Store } from '../types/marketplace';
import { BagPanel } from '../components/bag/BagPanel';
import { InteractiveProductCard } from '../components/bag/InteractiveProductCard';

interface ShopHomePageProps {
  stores: Store[];
  products: Product[];
  cart: CartItem[];
  isVerifiedStudent: boolean;
  isDropTargetActive: boolean;
  dropPulseKey: number;
  draggingProductId: string | null;
  desktopBagRef: React.RefObject<HTMLDivElement | null>;
  desktopOpeningRef: React.RefObject<HTMLDivElement | null>;
  onStartDrag: (product: Product, event: React.PointerEvent, packetEl: HTMLElement) => void;
  onAddClick: (product: Product, packetEl: HTMLElement) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onConfirmOrder: (paymentMethod: PaymentMethod) => void;
}

export const ShopHomePage: React.FC<ShopHomePageProps> = ({
  stores,
  products,
  cart,
  isVerifiedStudent,
  isDropTargetActive,
  dropPulseKey,
  draggingProductId,
  desktopBagRef,
  desktopOpeningRef,
  onStartDrag,
  onAddClick,
  onUpdateQty,
  onRemoveItem,
  onConfirmOrder,
}) => {
  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
      {/* LEFT: Persistent Realistic Transparent Shopping Bag (Desktop) */}
      <aside className="hidden lg:block lg:w-[340px] lg:shrink-0 lg:sticky lg:top-20">
        <BagPanel
          cart={cart}
          products={products}
          stores={stores}
          isDropTargetActive={isDropTargetActive}
          dropPulseKey={dropPulseKey}
          bagRef={desktopBagRef}
          openingRef={desktopOpeningRef}
          isVerifiedStudent={isVerifiedStudent}
          onUpdateQty={onUpdateQty}
          onRemoveItem={onRemoveItem}
          onConfirmOrder={onConfirmOrder}
        />
      </aside>

      {/* RIGHT: Clean Two-Store Product Showcase */}
      <div className="min-w-0 flex-1 space-y-8 pb-24 lg:pb-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.07] pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#F5F5F5]">
              Pick &amp; Drop into Your Bag
            </h1>
            <p className="mt-1 text-sm text-[#9CA3AF]">
              Self-pickup only • Pay at pickup • ₹0 buyer fees
            </p>
          </div>
          <span className="text-xs text-[#D4AF37]">8-min hold after confirm</span>
        </div>

        {stores.map((store) => {
          const storeProducts = products.filter(
            (p) =>
              p.storeId === store.id &&
              p.approvalStatus === 'approved' &&
              !p.isArchived &&
              p.isActive
          );
          const storeUnavailable =
            store.approvalStatus !== 'approved' || !store.isOpen || store.vacationMode;
          return (
            <section key={store.id} aria-label={store.name} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-lg font-bold text-[#F5F5F5]">{store.name}</h2>
                    {storeUnavailable ? (
                      <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
                        {store.vacationMode ? 'Vacation Mode' : 'Closed'}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-[#9CA3AF]">{store.description}</p>
                </div>

                {isVerifiedStudent ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-3 py-1 text-xs font-medium text-[#D4AF37]">
                    <MapPin className="h-3.5 w-3.5" />
                    {store.roomNumber}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#19191F] px-3 py-1 text-xs text-[#9CA3AF]">
                    <Lock className="h-3 w-3" />
                    Verify student ID for room
                  </span>
                )}
              </div>

              <div className="ak-shelf-bay space-y-6">
                {Array.from({ length: Math.ceil(storeProducts.length / 3) }, (_, rowIdx) => {
                  const shelfProducts = storeProducts.slice(rowIdx * 3, rowIdx * 3 + 3);
                  return (
                    <div key={`${store.id}-shelf-${rowIdx}`}>
                      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:gap-4 xl:grid-cols-3">
                        {shelfProducts.map((product) => {
                          const inBagQty =
                            cart.find((item) => item.productId === product.id)?.quantity ?? 0;
                          return (
                            <InteractiveProductCard
                              key={product.id}
                              product={product}
                              inBagQty={inBagQty}
                              isBeingDragged={draggingProductId === product.id}
                              onStartDrag={onStartDrag}
                              onAddClick={onAddClick}
                            />
                          );
                        })}
                      </div>
                      <div className="ak-shelf-ledge" aria-hidden="true" />
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
