'use client';

import { useEffect, useRef, useState } from 'react';

const COVERED_COLUMNS = 32;
const STEP_COLUMNS = 100;
const STEP_MS = 80;
const PALETTE = [[0, 0, 0], [52, 86, 28], [110, 156, 66], [178, 214, 122]];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function drawDither(canvas: HTMLCanvasElement, image: HTMLImageElement, columns: number) {
  const rows = (columns * 3) / 4;
  canvas.width = columns;
  canvas.height = rows;

  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;

  const scale = Math.min(columns / image.naturalWidth, rows / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, (columns - width) / 2, (rows - height) / 2, width, height);

  const pixels = context.getImageData(0, 0, columns, rows);
  const { data } = pixels;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % columns;
    const y = Math.floor(i / 4 / columns);
    const light = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
    const threshold = BAYER[(y % 4) * 4 + (x % 4)] / 16 - 0.47;
    const shade = Math.max(0, Math.min(3, Math.round(light * 3 + threshold)));
    data.set([...PALETTE[shade], 255], i);
  }
  context.putImageData(pixels, 0, 0);
}

export default function CoveredImage({ src, canReveal = true }: { src: string; canReveal?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [holding, setHolding] = useState(false);
  const [clear, setClear] = useState(false);

  const draw = (columns: number) => {
    if (canvasRef.current && imageRef.current) drawDither(canvasRef.current, imageRef.current, columns);
  };

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;

    image.onload = () => {
      draw(COVERED_COLUMNS);
      setStatus('ready');
    };
    image.onerror = () => setStatus('failed');
    image.src = src;

    return () => {
      image.onload = image.onerror = null;
      window.clearTimeout(timerRef.current);
    };
  }, [src]);

  const reveal = () => {
    setClear(true);
    navigator.vibrate?.(10);
  };

  const press = () => {
    if (holding || status !== 'ready') return;
    setHolding(true);

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      reveal();
      return;
    }
    timerRef.current = window.setTimeout(() => {
      draw(STEP_COLUMNS);
      timerRef.current = window.setTimeout(reveal, STEP_MS);
    }, STEP_MS);
  };

  const release = () => {
    window.clearTimeout(timerRef.current);
    setHolding(false);
    setClear(false);
    draw(COVERED_COLUMNS);
  };

  const frameClass = 'relative block w-full aspect-[4/3] rounded-2xl overflow-hidden bg-black';
  const picture = (
    <>
      <canvas ref={canvasRef} aria-hidden className="w-full h-full [image-rendering:pixelated]" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imageRef}
        alt={clear ? 'Reported image' : ''}
        draggable={false}
        className={`absolute inset-0 w-full h-full object-contain bg-black ${clear ? '' : 'invisible'}`}
      />
    </>
  );

  if (!canReveal) return <div className={frameClass}>{picture}</div>;

  return (
    <button
      type="button"
      aria-label="Press and hold to see the image"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={(e) => {
        if (e.key !== ' ') return;
        e.preventDefault();
        press();
      }}
      onKeyUp={release}
      onBlur={release}
      onContextMenu={(e) => e.preventDefault()}
      className={`${frameClass} touch-none select-none [-webkit-touch-callout:none] transition-transform duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-green-400 ${holding ? 'scale-[0.98]' : ''}`}
    >
      {picture}
      {!holding && (
        <span className="absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-black/75 rounded-full text-sm font-medium whitespace-nowrap">
          {{ loading: 'Loading...', ready: 'Press and hold to see it', failed: "The image didn't load. Refresh to try again" }[status]}
        </span>
      )}
    </button>
  );
}
