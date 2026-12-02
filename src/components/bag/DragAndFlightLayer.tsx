import React from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Product } from '../../types/marketplace';
import { CutoutImage } from '../../utils/cutoutImage';

export interface ActiveDragState {
  product: Product;
  x: number;
  y: number;
  tiltDeg: number;
  originRect: DOMRect;
  phase: 'dragging' | 'dropping' | 'returning';
  dropTargetRect?: DOMRect;
}

export interface FlightItem {
  id: string;
  product: Product;
  fromRect: DOMRect;
  toRect: DOMRect;
}

interface DragAndFlightLayerProps {
  dragState: ActiveDragState | null;
  flights: FlightItem[];
  onFlightComplete: (flightId: string) => void;
}

export const DragAndFlightLayer: React.FC<DragAndFlightLayerProps> = ({
  dragState,
  flights,
  onFlightComplete,
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">
      {/* Curved Click-to-Add Product Flights */}
      <AnimatePresence>
        {flights.map((flight) => {
          const startX = flight.fromRect.left + flight.fromRect.width / 2;
          const startY = flight.fromRect.top + flight.fromRect.height / 2;
          const endX = flight.toRect.left + flight.toRect.width / 2;
          const endY = flight.toRect.top + Math.min(48, flight.toRect.height * 0.28);
          const midX = (startX + endX) / 2;
          const arcPeakY = Math.min(startY, endY) - 85;

          return (
            <motion.div
              key={flight.id}
              initial={{
                x: startX - 48,
                y: startY - 48,
                scale: 1,
                rotate: 0,
                opacity: 1,
              }}
              animate={
                prefersReducedMotion
                  ? { x: endX - 48, y: endY - 48, scale: 0.45, opacity: 0 }
                  : {
                      x: [startX - 48, midX - 48, endX - 48],
                      y: [startY - 48, arcPeakY - 48, endY - 48],
                      scale: [1, 1.08, 0.42],
                      rotate: [0, -16, 10],
                      opacity: [1, 1, 0.15],
                    }
              }
              transition={{
                duration: prefersReducedMotion ? 0.15 : 0.56,
                ease: [0.22, 1, 0.36, 1],
                times: prefersReducedMotion ? undefined : [0, 0.46, 1],
              }}
              onAnimationComplete={() => onFlightComplete(flight.id)}
              className="fixed left-0 top-0 h-24 w-24"
            >
              <CutoutImage
                src={flight.product.imageSrc}
                cutoutMode={flight.product.cutoutMode}
                alt=""
                className="h-full w-full object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.75)]"
              />
            </motion.div>
          );
        })}
      </AnimatePresence>

      {/* Active Hand Drag-and-Drop Overlay */}
      {dragState ? (
        <div className="fixed inset-0">
          {dragState.phase === 'dragging' ? (
            <div
              className="fixed left-0 top-0"
              style={{
                transform: `translate3d(${dragState.x - 56}px, ${dragState.y - 38}px, 0)`,
                willChange: 'transform',
              }}
            >
              {/* Product Packet held by hand */}
              <div
                className="relative h-28 w-28"
                style={{
                  transform: `rotate(${dragState.tiltDeg}deg)`,
                  transition: 'transform 60ms linear',
                }}
              >
                <CutoutImage
                  src={dragState.product.imageSrc}
                  cutoutMode={dragState.product.cutoutMode}
                  alt=""
                  className="h-full w-full object-contain drop-shadow-[0_20px_28px_rgba(0,0,0,0.8)]"
                />
              </div>

              {/* Isolated Realistic Hand Gripping Top of Packet */}
              <div className="pointer-events-none absolute -left-8 -top-20 h-32 w-32">
                <CutoutImage
                  src="/assets/hand-grip.jpg"
                  alt=""
                  className="h-full w-full object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.75)]"
                />
              </div>
            </div>
          ) : dragState.phase === 'dropping' && dragState.dropTargetRect ? (
            <>
              {/* Packet falls with gravity into bag opening */}
              <motion.div
                initial={{
                  x: dragState.x - 56,
                  y: dragState.y - 38,
                  scale: 1,
                  rotate: dragState.tiltDeg,
                  opacity: 1,
                }}
                animate={{
                  x: dragState.dropTargetRect.left + dragState.dropTargetRect.width / 2 - 56,
                  y: dragState.dropTargetRect.top + 38,
                  scale: 0.42,
                  rotate: 8,
                  opacity: 0.1,
                }}
                transition={{ duration: 0.34, ease: [0.4, 0, 1, 1] }}
                className="fixed left-0 top-0 h-28 w-28"
              >
                <CutoutImage
                  src={dragState.product.imageSrc}
                  cutoutMode={dragState.product.cutoutMode}
                  alt=""
                  className="h-full w-full object-contain"
                />
              </motion.div>

              {/* Hand switches to open/release pose and fades out */}
              <motion.div
                initial={{
                  x: dragState.x - 88,
                  y: dragState.y - 118,
                  opacity: 1,
                  scale: 1,
                }}
                animate={{
                  x: dragState.x - 88,
                  y: dragState.y - 140,
                  opacity: 0,
                  scale: 0.96,
                }}
                transition={{ duration: 0.32, ease: 'easeOut' }}
                className="fixed left-0 top-0 h-32 w-32"
              >
                <CutoutImage
                  src="/assets/hand-release.jpg"
                  alt=""
                  className="h-full w-full object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.75)]"
                />
              </motion.div>
            </>
          ) : (
            /* Returning smoothly to original card if dropped outside bag */
            <motion.div
              initial={{
                x: dragState.x - 56,
                y: dragState.y - 38,
                scale: 1,
                opacity: 1,
              }}
              animate={{
                x: dragState.originRect.left + dragState.originRect.width / 2 - 56,
                y: dragState.originRect.top + dragState.originRect.height / 2 - 56,
                scale: 0.85,
                opacity: 0,
              }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="fixed left-0 top-0 h-28 w-28"
            >
              <CutoutImage
                src={dragState.product.imageSrc}
                alt=""
                className="h-full w-full object-contain"
              />
            </motion.div>
          )}
        </div>
      ) : null}
    </div>
  );
};
