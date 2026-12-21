import { useEffect, useRef } from 'react';

interface Flake {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  swayOffset: number;
  opacity: number;
}

/**
 * Nieve cayendo de fondo durante diciembre — decorativo, nunca intercepta clics
 * (`pointer-events: none`) y respeta `prefers-reduced-motion` (no anima, solo deja ver un copo
 * estático tenue). Un solo canvas fijo sobre toda la app, montado una vez en `Shell`.
 */
export default function SnowOverlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;

    const FLAKE_COUNT = Math.min(90, Math.round((width * height) / 18000));
    const flakes: Flake[] = Array.from({ length: FLAKE_COUNT }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 2.2 + 1.2,
      speed: Math.random() * 0.6 + 0.3,
      drift: Math.random() * 0.6 - 0.3,
      swayOffset: Math.random() * Math.PI * 2,
      opacity: Math.random() * 0.5 + 0.4,
    }));

    const onResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
    };
    window.addEventListener('resize', onResize);

    // Fondo de la app muy claro (#f8fafc): copos blancos puros casi no se ven, así que se tiñen
    // de un azul suave de marca (en vez de blanco) — se leen como nieve y quedan dentro de los
    // tonos de Toroto en lugar del verde/rojo navideño genérico.
    const drawFlake = (f: Flake) => {
      ctx.globalAlpha = f.opacity;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = '#8fb8ea';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(f.x - f.r * 0.3, f.y - f.r * 0.3, f.r * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fill();
    };

    if (reduceMotion) {
      for (const f of flakes) drawFlake(f);
      return () => window.removeEventListener('resize', onResize);
    }

    let frame = 0;
    let rafId: number;
    const tick = () => {
      frame++;
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.y += f.speed;
        f.x += Math.sin(frame * 0.01 + f.swayOffset) * 0.4 + f.drift * 0.1;
        if (f.y > height + 4) {
          f.y = -4;
          f.x = Math.random() * width;
        }
        if (f.x > width + 4) f.x = -4;
        if (f.x < -4) f.x = width + 4;
        drawFlake(f);
      }
      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(rafId);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="fixed inset-0 z-40 pointer-events-none" />;
}
