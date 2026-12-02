import React, { useRef } from 'react';
import { GripVertical, Plus } from 'lucide-react';
import { formatInr, getAvailableStock } from '../../data/mockData';
import { Product } from '../../types/marketplace';
import { CutoutImage } from '../../utils/cutoutImage';
import { Button } from '../ui/Button';

interface InteractiveProductCardProps {
  product: Product;
  inBagQty: number;
  isBeingDragged: boolean;
  onStartDrag: (product: Product, event: React.PointerEvent, packetEl: HTMLElement) => void;
  onAddClick: (product: Product, packetEl: HTMLElement) => void;
}

export const InteractiveProductCard: React.FC<InteractiveProductCardProps> = ({
  product,
  inBagQty,
  isBeingDragged,
  onStartDrag,
  onAddClick,
}) => {
  const packetRef = useRef<HTMLDivElement | null>(null);
  const availableStock = getAvailableStock(product);
  const availableToAdd = availableStock - inBagQty;
  const isMaxedOrOut = availableToAdd <= 0 || !product.isActive;

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#19191F] p-4 transition-colors hover:border-[#D4AF37]/35">
      {/* Draggable Product Packet Visual */}
      <div
        ref={packetRef}
        onPointerDown={(e) => {
          if (isMaxedOrOut || !packetRef.current) return;
          onStartDrag(product, e, packetRef.current);
        }}
        role="button"
        tabIndex={isMaxedOrOut ? -1 : 0}
        aria-label={`Drag ${product.name} to bag or press Enter to add`}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isMaxedOrOut && packetRef.current) {
            e.preventDefault();
            onAddClick(product, packetRef.current);
          }
        }}
        style={{ touchAction: isMaxedOrOut ? 'auto' : 'pan-y' }}
        className={`relative flex h-40 items-end justify-center rounded-xl border border-white/[0.05] bg-[#0B0B0D]/70 px-3 pb-3 pt-4 select-none transition-all ${
          isMaxedOrOut
            ? 'opacity-50 cursor-not-allowed'
            : 'cursor-grab active:cursor-grabbing hover:bg-[#0B0B0D]'
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 h-3 w-24 rounded-full bg-black/55 blur-md"
        />
        <div
          className={`relative z-10 h-28 w-28 transition-transform duration-200 ${
            isBeingDragged ? 'opacity-25 scale-90' : 'group-hover:scale-105 group-hover:-translate-y-1'
          }`}
        >
          <CutoutImage
            src={product.imageSrc}
            cutoutMode={product.cutoutMode}
            alt={`${product.name} ${product.packInfo}`}
            className="h-full w-full object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.7)]"
          />
        </div>

        {!isMaxedOrOut ? (
          <span className="pointer-events-none absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[#19191F]/90 px-2 py-0.5 text-[10px] text-[#9CA3AF] opacity-75 group-hover:opacity-100">
            <GripVertical className="h-3 w-3 text-[#D4AF37]" />
            Drag
          </span>
        ) : null}

        {inBagQty > 0 ? (
          <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-[#D4AF37] px-2 py-0.5 font-mono text-[10px] font-bold text-[#0B0B0D]">
            {inBagQty} in bag
          </span>
        ) : null}
      </div>

      {/* Product Details */}
      <div className="mt-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#F5F5F5] leading-snug">
              {product.name}
            </h3>
            <p className="mt-0.5 text-xs text-[#9CA3AF]">
              {product.packInfo} • {availableStock} avail
              {product.reservedStock > 0 ? ` (${product.reservedStock} held)` : ''}
            </p>
          </div>
          <span className="font-mono text-base font-bold text-[#F5F5F5]">
            {formatInr(product.pricePaise)}
          </span>
        </div>
      </div>

      {/* Conventional Accessible Add to Bag Button */}
      <div className="mt-4">
        <Button
          variant="primary"
          size="sm"
          fullWidth
          disabled={isMaxedOrOut}
          onClick={() => {
            if (packetRef.current && !isMaxedOrOut) {
              onAddClick(product, packetRef.current);
            }
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          {availableStock <= 0
            ? 'Out of Stock'
            : availableToAdd <= 0
              ? 'Max Available in Bag'
              : 'Add to Bag'}
        </Button>
      </div>
    </article>
  );
};
