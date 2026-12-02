import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CartItem, Product } from '../../types/marketplace';
import { CutoutImage } from '../../utils/cutoutImage';

interface TransparentShoppingBagProps {
  cart: CartItem[];
  products: Product[];
  isDropTargetActive: boolean;
  dropPulseKey: number;
  bagRef?: React.RefObject<HTMLDivElement | null>;
  openingRef?: React.RefObject<HTMLDivElement | null>;
  compact?: boolean;
}

interface VisualPacket {
  key: string;
  product: Product;
  xOffset: number;
  yOffset: number;
  rotate: number;
  zIndex: number;
}

export const TransparentShoppingBag: React.FC<TransparentShoppingBagProps> = ({
  cart,
  products,
  isDropTargetActive,
  dropPulseKey,
  bagRef,
  openingRef,
  compact = false,
}) => {
  const prefersReducedMotion = useReducedMotion();

  // Expand cart quantities into individual miniature packets stacked naturally inside the bag
  const visualPackets = useMemo<VisualPacket[]>(() => {
    const list: VisualPacket[] = [];
    let idx = 0;
    for (const item of cart) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) continue;
      const count = Math.min(item.quantity, 6);
      for (let i = 0; i < count; i++) {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const xSpread = col === 0 ? -36 : col === 1 ? 2 : 38;
        const jitter = ((idx * 17) % 13) - 6;
        const rot = ((idx * 23) % 28) - 14;
        list.push({
          key: `${product.id}-${i}-${idx}`,
          product,
          xOffset: xSpread + jitter,
          yOffset: row * 24 + ((idx * 7) % 8),
          rotate: rot,
          zIndex: 10 + idx,
        });
        idx++;
      }
    }
    return list.slice(0, 12);
  }, [cart, products]);

  const totalCount = cart.reduce((s, i) => s + i.quantity, 0);

  if (compact) {
    return (
      <div
        ref={bagRef}
        className={`relative flex h-14 w-14 shrink-0 items-center justify-center transition-transform duration-200 ${
          isDropTargetActive ? 'scale-110' : 'scale-100'
        }`}
      >
        {/* Compact transparent bag silhouette */}
        <svg viewBox="0 0 64 64" className="h-14 w-14 overflow-visible" aria-hidden="true">
          <path
            d="M22 20 C22 10, 42 10, 42 20"
            fill="none"
            stroke="#D4AF37"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.7"
          />
          <rect
            x="12"
            y="19"
            width="40"
            height="38"
            rx="6"
            fill="rgba(255,255,255,0.06)"
            stroke={isDropTargetActive ? '#D4AF37' : 'rgba(212,175,55,0.45)'}
            strokeWidth="1.5"
          />
        </svg>
        <div className="pointer-events-none absolute inset-x-3 bottom-2 flex items-end justify-center -space-x-2">
          {visualPackets.slice(0, 3).map((pkt) => (
            <CutoutImage
              key={pkt.key}
              src={pkt.product.imageSrc}
              cutoutMode={pkt.product.cutoutMode}
              alt=""
              className="h-6 w-6 object-contain drop-shadow"
              style={{ transform: `rotate(${pkt.rotate * 0.6}deg)` }}
            />
          ))}
        </div>
        {totalCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D4AF37] px-1 font-mono text-[10px] font-bold text-[#0B0B0D] shadow">
            {totalCount}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <motion.div
      ref={bagRef}
      key={dropPulseKey}
      animate={
        prefersReducedMotion
          ? undefined
          : dropPulseKey > 0
            ? { y: [0, 7, -3, 0], scaleY: [1, 0.965, 1.015, 1] }
            : { y: 0, scaleY: 1 }
      }
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className="relative mx-auto flex h-[280px] w-[240px] select-none items-end justify-center"
      aria-label={`Shopping bag with ${totalCount} items`}
    >
      {/* Ambient floor shadow under the bag */}
      <div
        className={`pointer-events-none absolute bottom-1 h-5 w-44 rounded-full blur-md transition-all duration-300 ${
          isDropTargetActive ? 'bg-[#D4AF37]/25 scale-105' : 'bg-black/80'
        }`}
        aria-hidden="true"
      />

      {/* LAYER 1A: Back Handle */}
      <svg
        viewBox="0 0 240 280"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <path
          d="M 86 78 C 86 24, 154 24, 154 78"
          fill="none"
          stroke="url(#handleBackGrad)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <defs>
          <linearGradient id="handleBackGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#8B6F1F" />
            <stop offset="50%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#6D5615" />
          </linearGradient>
        </defs>
      </svg>

      {/* LAYER 1B: Bag Back Wall + Top Opening */}
      <div
        ref={openingRef}
        className={`relative h-[206px] w-[198px] rounded-b-[26px] rounded-t-[10px] border transition-all duration-200 ${
          isDropTargetActive
            ? 'border-[#D4AF37]/75 shadow-[0_0_32px_rgba(212,175,55,0.22)] scale-[1.03]'
            : 'border-white/[0.14]'
        }`}
        style={{
          background:
            'linear-gradient(180deg, rgba(35,35,44,0.55) 0%, rgba(20,20,26,0.72) 65%, rgba(12,12,16,0.88) 100%)',
        }}
      >
        {/* Top oval opening depth */}
        <div
          className={`mx-auto -mt-2 h-5 w-[184px] rounded-[50%] border transition-transform duration-200 ${
            isDropTargetActive
              ? 'border-[#D4AF37] bg-[#D4AF37]/12 scale-y-125'
              : 'border-white/20 bg-[#0B0B0D]/80'
          }`}
          aria-hidden="true"
        />

        {/* Subtle vertical polyethylene gusset lines */}
        <div
          className="pointer-events-none absolute inset-y-4 left-4 w-px bg-gradient-to-b from-white/15 via-white/5 to-transparent"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-y-4 right-4 w-px bg-gradient-to-b from-white/15 via-white/5 to-transparent"
          aria-hidden="true"
        />

        {/* LAYER 2: Actual Miniature Product Packets Inside Bag */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 top-6 overflow-hidden">
          {visualPackets.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center px-3">
              <span className="text-[11px] font-medium text-[#9CA3AF]/75">
                Drag snacks here
              </span>
              <span className="mt-0.5 text-[10px] text-[#9CA3AF]/50">
                or tap Add to Bag
              </span>
            </div>
          ) : (
            visualPackets.map((pkt) => (
              <motion.div
                key={pkt.key}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { y: -120, scale: 1.15, opacity: 0.4, rotate: pkt.rotate * 1.4 }
                }
                animate={{
                  y: -pkt.yOffset,
                  x: pkt.xOffset,
                  scale: 1,
                  opacity: 1,
                  rotate: pkt.rotate,
                }}
                transition={{
                  type: 'spring',
                  stiffness: 340,
                  damping: 22,
                  mass: 0.9,
                }}
                style={{ zIndex: pkt.zIndex }}
                className="absolute bottom-1 left-1/2 -translate-x-1/2"
              >
                <CutoutImage
                  src={pkt.product.imageSrc}
                  cutoutMode={pkt.product.cutoutMode}
                  alt={pkt.product.name}
                  className="h-20 w-20 object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.65)]"
                />
              </motion.div>
            ))
          )}
        </div>

        {/* LAYER 3: Bag Front Transparent Film (overlays packets for true occlusion) */}
        <div
          className="pointer-events-none absolute inset-0 z-30 rounded-b-[26px] rounded-t-[10px] overflow-hidden"
          style={{
            background:
              'linear-gradient(125deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.03) 34%, rgba(255,255,255,0.01) 62%, rgba(212,175,55,0.09) 100%)',
            boxShadow:
              'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -14px 24px rgba(0,0,0,0.35)',
          }}
          aria-hidden="true"
        >
          {/* Specular diagonal sheen */}
          <div className="absolute -left-10 top-6 h-44 w-14 rotate-[18deg] bg-gradient-to-r from-transparent via-white/[0.11] to-transparent blur-[1px]" />
          {/* Subtle gold brand imprint on front film */}
          <div className="absolute inset-x-0 bottom-3 flex justify-center">
            <span className="rounded-full border border-[#D4AF37]/25 bg-[#0B0B0D]/40 px-2.5 py-0.5 font-display text-[10px] tracking-[0.18em] text-[#D4AF37]/80 backdrop-blur-[2px]">
              AFTER9
            </span>
          </div>
        </div>
      </div>

      {/* LAYER 4: Front Handle & Gold Grommets */}
      <svg
        viewBox="0 0 240 280"
        className="pointer-events-none absolute inset-0 z-40 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="handleFrontGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#E8C766" />
            <stop offset="55%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#A68222" />
          </linearGradient>
        </defs>
        <circle cx="84" cy="84" r="4" fill="#D4AF37" />
        <circle cx="156" cy="84" r="4" fill="#D4AF37" />
        <path
          d="M 84 84 C 84 32, 156 32, 156 84"
          fill="none"
          stroke="url(#handleFrontGrad)"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
      </svg>
    </motion.div>
  );
};
