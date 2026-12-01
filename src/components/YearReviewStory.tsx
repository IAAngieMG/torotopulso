import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Wish } from '../lib/apiClient.ts';

/**
 * "Pulso Wrapped": el motor de navegación tipo stories (Spotify Wrapped / Instagram) para el
 * Resumen del año — un carrusel de tarjetas a pantalla ancha, cada una con su propio color y
 * animación de entrada, navegable con flechas, teclado o arrastrando. El contenido de cada
 * tarjeta (qué dato, qué color) lo define quien use `StoryDeck`, aquí solo vive el motor y las
 * piezas visuales compartidas (número animado, anillo de progreso, confeti, uvas).
 */

export interface StorySlideArgs {
  isActive: boolean;
}

export type StorySlideRender = (args: StorySlideArgs) => ReactNode;

const SWIPE_THRESHOLD_PX = 50;

export function StoryDeck({ slides, onExit }: { slides: StorySlideRender[]; onExit?: () => void }) {
  const [index, setIndex] = useState(0);
  const dragStartX = useRef<number | null>(null);
  const dragDeltaX = useRef(0);

  const goTo = (next: number) => setIndex(Math.max(0, Math.min(slides.length - 1, next)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goTo(index + 1);
      if (e.key === 'ArrowLeft') goTo(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, slides.length]);

  const onPointerDown = (clientX: number) => {
    dragStartX.current = clientX;
    dragDeltaX.current = 0;
  };
  const onPointerMove = (clientX: number) => {
    if (dragStartX.current === null) return;
    dragDeltaX.current = clientX - dragStartX.current;
  };
  const onPointerUp = () => {
    if (Math.abs(dragDeltaX.current) > SWIPE_THRESHOLD_PX) {
      goTo(index + (dragDeltaX.current < 0 ? 1 : -1));
    }
    dragStartX.current = null;
    dragDeltaX.current = 0;
  };

  return (
    <div className="relative w-full rounded-3xl overflow-hidden shadow-xl border border-black/5" style={{ height: 'min(78vh, 760px)', minHeight: 480 }}>
      <div
        className="flex h-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] touch-pan-y select-none"
        style={{ transform: `translateX(-${index * 100}%)` }}
        onTouchStart={e => onPointerDown(e.touches[0].clientX)}
        onTouchMove={e => onPointerMove(e.touches[0].clientX)}
        onTouchEnd={onPointerUp}
        onMouseDown={e => onPointerDown(e.clientX)}
        onMouseMove={e => dragStartX.current !== null && onPointerMove(e.clientX)}
        onMouseUp={onPointerUp}
        onMouseLeave={() => (dragStartX.current = null)}
      >
        {slides.map((SlideComponent, i) => (
          <div key={i} className="w-full h-full shrink-0 relative">
            <SlideComponent isActive={i === index} />
          </div>
        ))}
      </div>

      {/* Progreso tipo stories */}
      <div className="absolute top-3 left-3 right-3 flex gap-1.5 z-20">
        {slides.map((_, i) => (
          <button
            key={i}
            aria-label={`Ir a la tarjeta ${i + 1}`}
            onClick={() => goTo(i)}
            className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden"
          >
            <div className="h-full bg-white rounded-full transition-all duration-300" style={{ width: i <= index ? '100%' : '0%' }} />
          </button>
        ))}
      </div>

      {onExit && (
        <button
          onClick={onExit}
          aria-label="Cerrar"
          className="absolute top-7 right-3 z-20 text-white/80 hover:text-white bg-black/15 hover:bg-black/25 rounded-full p-1.5"
        >
          <X size={16} />
        </button>
      )}

      {index > 0 && (
        <button
          onClick={() => goTo(index - 1)}
          aria-label="Anterior"
          className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 items-center justify-center w-9 h-9 rounded-full bg-black/15 hover:bg-black/30 text-white"
        >
          <ChevronLeft size={18} />
        </button>
      )}
      {index < slides.length - 1 && (
        <button
          onClick={() => goTo(index + 1)}
          aria-label="Siguiente"
          className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 items-center justify-center w-9 h-9 rounded-full bg-black/15 hover:bg-black/30 text-white"
        >
          <ChevronRight size={18} />
        </button>
      )}

      {/* Zonas táctiles invisibles para avanzar/retroceder en móvil, debajo de cualquier botón de la tarjeta */}
      <div className="absolute inset-y-0 left-0 w-10 sm:hidden z-10" onClick={() => goTo(index - 1)} />
      <div className="absolute inset-y-0 right-0 w-10 sm:hidden z-10" onClick={() => goTo(index + 1)} />
    </div>
  );
}

/** Tarjeta base a pantalla completa dentro del deck: su propio fondo (gradiente) y layout centrado. */
export function Slide({ gradient, children, align = 'center' }: { gradient: string; children: ReactNode; align?: 'center' | 'start' }) {
  return (
    <div className={`w-full h-full flex flex-col ${align === 'center' ? 'items-center justify-center' : 'items-center justify-start pt-16'} text-center px-6 sm:px-10 py-10 overflow-y-auto ${gradient}`}>
      <div className="w-full max-w-sm flex flex-col items-center gap-3">{children}</div>
    </div>
  );
}

/** Reinicia sus animaciones de entrada (CSS con fill-mode "both") cada vez que la tarjeta vuelve a estar activa. */
export function Replay({ active, children, className }: { active: boolean; children: ReactNode; className?: string }) {
  return (
    <div key={active ? 'in' : 'out'} className={className}>
      {children}
    </div>
  );
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/** Cuenta hacia arriba desde 0 hasta `target` cada vez que `active` se vuelve true. */
export function useCountUp(target: number, active: boolean, durationMs = 1100): number {
  const [value, setValue] = useState(active ? 0 : target);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setValue(target * easeOutCubic(t));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    setValue(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, active]);
  return value;
}

/** Anillo de progreso (0-100) que se llena animado cuando la tarjeta está activa. */
export function ProgressRing({ pct, active, size = 128, stroke = 10, color = '#fff' }: { pct: number; active: boolean; size?: number; stroke?: number; color?: string }) {
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const animatedPct = useCountUp(pct, active, 1200);
  const offset = circumference - (Math.max(0, Math.min(100, animatedPct)) / 100) * circumference;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        style={{ transition: active ? 'none' : 'stroke-dashoffset 0.3s' }}
      />
    </svg>
  );
}

type ConfettiBit = { id: number; tx: number; ty: number; rot: number; color: string };

const CONFETTI_COLORS = ['#fbbf24', '#f472b6', '#a78bfa', '#34d399', '#60a5fa', '#fb7185'];

/** Ráfaga breve de confeti en CSS puro (sin librería), centrada en quien la dispara. */
function Confetti({ burstKey }: { burstKey: number }) {
  if (burstKey === 0) return null;
  const bits: ConfettiBit[] = Array.from({ length: 14 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
    const dist = 46 + Math.random() * 38;
    return {
      id: i,
      tx: Math.cos(angle) * dist,
      ty: Math.sin(angle) * dist,
      rot: Math.random() * 360,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    };
  });
  return (
    <div key={burstKey} className="absolute inset-0 pointer-events-none z-30">
      {bits.map(b => (
        <span
          key={b.id}
          className="absolute left-1/2 top-1/2 w-1.5 h-2.5 rounded-sm animate-confetti"
          style={{ background: b.color, '--tx': `${b.tx}px`, '--ty': `${b.ty}px`, '--rot': `${b.rot}deg` } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

const GRAPE_HUES = ['#a855f7', '#ec4899', '#f59e0b', '#22d3ee', '#34d399', '#f472b6', '#818cf8', '#fb7185', '#facc15', '#2dd4bf', '#c084fc', '#60a5fa'];

/**
 * Las "12 uvas" de fin de año: un deseo por mes (ver `buildWishes`). Cada uva brilla sola y, al
 * tocarla, truena en confeti y revela su deseo — la tradición de las 12 uvas, pero jugable.
 */
export function GrapesWishes({ wishes, active }: { wishes: Wish[]; active: boolean }) {
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [burstAt, setBurstAt] = useState<Record<number, number>>({});

  useEffect(() => {
    if (!active) {
      setRevealed(new Set());
      setBurstAt({});
    }
  }, [active]);

  const toggle = (i: number) => {
    setRevealed(prev => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else {
        next.add(i);
        setBurstAt(b => ({ ...b, [i]: (b[i] ?? 0) + 1 }));
      }
      return next;
    });
  };

  return (
    <div className="grid grid-cols-4 gap-2.5 sm:gap-3 w-full">
      {wishes.map((w, i) => {
        const isOpen = revealed.has(i);
        const hue = GRAPE_HUES[i % GRAPE_HUES.length];
        return (
          <button
            key={w.month}
            onClick={() => toggle(i)}
            aria-expanded={isOpen}
            className={`relative aspect-square rounded-2xl border transition-all duration-300 flex flex-col items-center justify-center gap-0.5 p-1 overflow-visible ${
              isOpen ? 'bg-white/95 border-white scale-[1.03]' : 'bg-white/10 border-white/25 hover:bg-white/20'
            }`}
            style={{ animationDelay: `${i * 70}ms` }}
          >
            <Confetti burstKey={burstAt[i] ?? 0} />
            {!isOpen ? (
              <>
                <span
                  className="text-2xl sm:text-3xl animate-grape-float animate-grape-glow"
                  style={{ color: hue, animationDelay: `${i * 180}ms` }}
                >
                  🍇
                </span>
                <span className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wide text-white/80">{w.month}</span>
              </>
            ) : (
              <div className="animate-pop-in flex flex-col items-center gap-0.5">
                <span className="text-[9px] font-bold uppercase tracking-wide" style={{ color: hue }}>
                  {w.month}
                </span>
                <p className="text-[9px] sm:text-[10px] leading-tight text-slate-700 font-medium">{w.text}</p>
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
