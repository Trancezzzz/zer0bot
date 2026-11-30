import { useEffect, useRef, useState } from 'react';
import { Crop } from 'lucide-react';
import { api } from './api';

type Rect = { x: number; y: number; width: number; height: number };

/** Full-screen overlay for "Screenshot to ask": drag to select a region, Enter for the whole screen. */
export function Capture() {
  const [src, setSrc] = useState<string | null>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const done = useRef(false);

  const finish = (r: Rect | null) => {
    if (done.current) return;
    done.current = true;
    void api.invoke('capture:finish', { rect: r });
  };

  useEffect(() => {
    void api.invoke('capture:source').then((s) => setSrc(s.dataUrl), () => finish(null));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(null);
      if (e.key === 'Enter') finish({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toRect = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  });

  return (
    <div
      className="fixed inset-0 cursor-crosshair select-none"
      onMouseDown={(e) => {
        setStart({ x: e.clientX, y: e.clientY });
        setRect(null);
      }}
      onMouseMove={(e) => start && setRect(toRect(start, { x: e.clientX, y: e.clientY }))}
      onMouseUp={(e) => {
        if (!start) return;
        const r = toRect(start, { x: e.clientX, y: e.clientY });
        setStart(null);
        if (r.width > 4 && r.height > 4) finish(r);
      }}
    >
      {src && <img src={src} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />}
      {/* Dim everything except the selection (a huge box-shadow around the selected box). */}
      {rect ? (
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-[#00E5FF]"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.5)' }}
        >
          <span className="absolute -top-7 left-0 rounded-md bg-black/80 px-2 py-0.5 font-mono text-[0.6875rem] text-white">
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-black/40" />
      )}
      {!start && (
        <div className="z-fade-up pointer-events-none absolute left-1/2 top-8 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/80 px-4 py-2 text-sm text-white shadow-2xl backdrop-blur">
          <Crop size={15} aria-hidden="true" /> Drag to select an area · Enter for full screen · Esc to cancel
        </div>
      )}
    </div>
  );
}
