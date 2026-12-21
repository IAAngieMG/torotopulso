import { useEffect, useRef } from 'react';
import type { SeasonalThemeId } from '../lib/seasonalTheme.ts';

interface Particle {
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  swayOffset: number;
  opacity: number;
  rotation: number;
  rotationSpeed: number;
  color: string;
}

type DrawFn = (ctx: CanvasRenderingContext2D, p: Particle) => void;

interface ParticleConfig {
  colors: string[];
  sizeRange: [number, number];
  speedRange: [number, number];
  draw: DrawFn;
}

// Fondo de la app muy claro (#f8fafc): blanco puro casi no se ve, así que cada partícula se tiñe
// de un tono que SÍ contrasta (azul de marca para la nieve, dorado/azul para confeti, etc.) en vez
// de blanco/rojo/verde navideño genérico — mantiene la paleta de Toroto en cada mes.
const drawSnow: DrawFn = (ctx, p) => {
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(p.x - p.size * 0.3, p.y - p.size * 0.3, p.size * 0.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fill();
};

const drawConfetti: DrawFn = (ctx, p) => {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rotation);
  ctx.fillStyle = p.color;
  ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size);
  ctx.restore();
};

const drawHeart: DrawFn = (ctx, p) => {
  const s = p.size;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rotation * 0.25); // las hearts se mecen suave, no giran como confeti
  ctx.beginPath();
  ctx.moveTo(0, s * 0.3);
  ctx.bezierCurveTo(-s, -s * 0.4, -s * 0.5, -s * 1.1, 0, -s * 0.4);
  ctx.bezierCurveTo(s * 0.5, -s * 1.1, s, -s * 0.4, 0, s * 0.3);
  ctx.closePath();
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.restore();
};

const drawPetal: DrawFn = (ctx, p) => {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rotation);
  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

const PARTICLE_CONFIGS: Record<SeasonalThemeId, ParticleConfig> = {
  diciembre: { colors: ['#8fb8ea'], sizeRange: [1.2, 3.4], speedRange: [0.3, 0.9], draw: drawSnow },
  enero: { colors: ['#c9960c', '#0055b8', '#a9bdd6'], sizeRange: [2, 4], speedRange: [0.5, 1.1], draw: drawConfetti },
  'san-valentin': { colors: ['#d6447e', '#6c98e0'], sizeRange: [3, 5.5], speedRange: [0.3, 0.7], draw: drawHeart },
  primavera: { colors: ['#8bc34a', '#f3a6c0', '#c7e59a'], sizeRange: [2.5, 4.5], speedRange: [0.25, 0.6], draw: drawPetal },
};

/**
 * Animación de fondo por mes (diciembre = nieve, enero = confeti, febrero = corazones, marzo =
 * pétalos) — decorativo, nunca intercepta clics (`pointer-events: none`) y respeta
 * `prefers-reduced-motion` (deja ver las partículas quietas, sin animar). Un solo canvas fijo
 * sobre toda la app, montado una vez en `Shell` (y en `Login`) según `me.seasonalTheme.current`.
 */
export default function SeasonalParticles({ theme }: { theme: SeasonalThemeId }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const config = PARTICLE_CONFIGS[theme];
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;

    const [minSize, maxSize] = config.sizeRange;
    const [minSpeed, maxSpeed] = config.speedRange;
    const COUNT = Math.min(70, Math.round((width * height) / 20000));
    const particles: Particle[] = Array.from({ length: COUNT }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      size: Math.random() * (maxSize - minSize) + minSize,
      speed: Math.random() * (maxSpeed - minSpeed) + minSpeed,
      drift: Math.random() * 0.6 - 0.3,
      swayOffset: Math.random() * Math.PI * 2,
      opacity: Math.random() * 0.5 + 0.4,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.02,
      color: config.colors[Math.floor(Math.random() * config.colors.length)],
    }));

    const onResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
    };
    window.addEventListener('resize', onResize);

    if (reduceMotion) {
      for (const p of particles) {
        ctx.globalAlpha = p.opacity;
        config.draw(ctx, p);
      }
      ctx.globalAlpha = 1;
      return () => window.removeEventListener('resize', onResize);
    }

    let frame = 0;
    let rafId: number;
    const tick = () => {
      frame++;
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.y += p.speed;
        p.x += Math.sin(frame * 0.01 + p.swayOffset) * 0.4 + p.drift * 0.1;
        p.rotation += p.rotationSpeed;
        if (p.y > height + 6) {
          p.y = -6;
          p.x = Math.random() * width;
        }
        if (p.x > width + 6) p.x = -6;
        if (p.x < -6) p.x = width + 6;
        ctx.globalAlpha = p.opacity;
        config.draw(ctx, p);
      }
      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(rafId);
    };
  }, [theme]);

  return <canvas ref={canvasRef} aria-hidden="true" className="fixed inset-0 z-40 pointer-events-none" />;
}
