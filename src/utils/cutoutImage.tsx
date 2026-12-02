import React, { useEffect, useState } from 'react';

export type CutoutMode = 'dark' | 'light' | 'blue-pack';

const cutoutCache = new Map<string, Promise<string>>();

/**
 * Removes connected background pixels from the image edges using BFS flood-fill,
 * feathers 1px boundary pixels, and crops tightly to the foreground bounding box.
 */
export function getTransparentCutout(src: string, mode: CutoutMode = 'dark'): Promise<string> {
  const cacheKey = `${mode}:${src}`;
  const existing = cutoutCache.get(cacheKey);
  if (existing) return existing;

  const promise = new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const maxDim = 560;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(src);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;
        const total = width * height;
        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        const isBgPixel = (idx: number) => {
          const p = idx * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const a = data[p + 3];
          if (a < 16) return true;

          if (mode === 'dark') {
            return r < 26 && g < 26 && b < 26;
          }
          if (mode === 'light') {
            const minC = Math.min(r, g, b);
            const maxC = Math.max(r, g, b);
            return minC > 205 && maxC - minC < 22;
          }
          // 'blue-pack': stop at royal/navy blue packet edges
          const isPacketBlue = b > r + 18 && b > 48;
          return !isPacketBlue;
        };

        const enqueue = (x: number, y: number) => {
          if (x < 0 || x >= width || y < 0 || y >= height) return;
          const idx = y * width + x;
          if (visited[idx]) return;
          if (isBgPixel(idx)) {
            visited[idx] = 1;
            queue[tail++] = idx;
          }
        };

        for (let x = 0; x < width; x++) {
          enqueue(x, 0);
          enqueue(x, height - 1);
        }
        for (let y = 0; y < height; y++) {
          enqueue(0, y);
          enqueue(width - 1, y);
        }

        while (head < tail) {
          const idx = queue[head++];
          data[idx * 4 + 3] = 0;

          const x = idx % width;
          const y = (idx - x) / width;

          enqueue(x + 1, y);
          enqueue(x - 1, y);
          enqueue(x, y + 1);
          enqueue(x, y - 1);
        }

        // Compute tight foreground bounding box and gently soften 1px outer rim
        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (visited[idx]) continue;
            const p = idx * 4;
            if (data[p + 3] > 12) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
            if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
              const hasBgNeighbor =
                visited[idx - 1] ||
                visited[idx + 1] ||
                visited[idx - width] ||
                visited[idx + width];
              if (hasBgNeighbor) {
                data[p + 3] = Math.round(data[p + 3] * 0.72);
              }
            }
          }
        }

        ctx.putImageData(imageData, 0, 0);

        if (maxX > minX && maxY > minY) {
          const pad = 4;
          const sx = Math.max(0, minX - pad);
          const sy = Math.max(0, minY - pad);
          const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
          const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

          const cropped = document.createElement('canvas');
          cropped.width = sw;
          cropped.height = sh;
          const cCtx = cropped.getContext('2d');
          if (cCtx) {
            cCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
            resolve(cropped.toDataURL('image/png'));
            return;
          }
        }

        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(src);
      }
    };

    img.onerror = () => resolve(src);
    img.src = src;
  });

  cutoutCache.set(cacheKey, promise);
  return promise;
}

interface CutoutImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  cutoutMode?: CutoutMode;
}

export const CutoutImage: React.FC<CutoutImageProps> = ({
  src,
  alt,
  cutoutMode = 'dark',
  className = '',
  ...rest
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);

  useEffect(() => {
    let active = true;
    getTransparentCutout(src, cutoutMode).then((url) => {
      if (active) setResolvedSrc(url);
    });
    return () => {
      active = false;
    };
  }, [src, cutoutMode]);

  return <img src={resolvedSrc} alt={alt} draggable={false} className={className} {...rest} />;
};
