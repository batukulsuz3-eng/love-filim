import React, { useEffect, useRef } from 'react';
import { ROOM_THEMES } from '../data/movieCatalog';

interface BanknoteAmbientLayerProps {
  themeId?: string;
  dataSaverMode?: boolean;
}

const BANKNOTE_IMAGE_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-11-28_at_17.54.16_faf685e2.jpeg';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  twinkleSpeed: number;
  phase: number;
  depth: number;
  isStar: boolean;
}

export const BanknoteAmbientLayer: React.FC<BanknoteAmbientLayerProps> = ({
  themeId = 'banknote-sapphire',
  dataSaverMode = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeTheme = ROOM_THEMES.find((t) => t.id === themeId) || ROOM_THEMES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || dataSaverMode) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let animId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const isMobile = width < 768;
    const particleCount = isMobile ? 24 : 52;

    const particles: Particle[] = Array.from({ length: particleCount }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.35,
      vy: -0.14 - Math.random() * 0.32,
      radius: i % 5 === 0 ? 1.8 + Math.random() * 1.4 : 0.8 + Math.random() * 1.5,
      alpha: 0.25 + Math.random() * 0.65,
      twinkleSpeed: 0.02 + Math.random() * 0.035,
      phase: Math.random() * Math.PI * 2,
      depth: 0.4 + Math.random() * 0.8,
      isStar: i % 6 === 0,
    }));

    let sweepOffset = -0.35;
    let lastDrawTime = 0;

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    window.addEventListener('resize', handleResize);

    const draw = (timestamp: number) => {
      if (document.hidden) {
        animId = requestAnimationFrame(draw);
        return;
      }
      if (timestamp - lastDrawTime < 34) {
        animId = requestAnimationFrame(draw);
        return;
      }
      lastDrawTime = timestamp;

      ctx.clearRect(0, 0, width, height);

      // Subtle diagonal banknote reflection sweep
      sweepOffset += 0.0018;
      if (sweepOffset > 1.45) sweepOffset = -0.45;
      const sx = sweepOffset * width;
      const sheen = ctx.createLinearGradient(sx - 240, 0, sx + 240, height);
      sheen.addColorStop(0, 'rgba(56, 189, 248, 0)');
      sheen.addColorStop(0.5, 'rgba(186, 230, 253, 0.075)');
      sheen.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, width, height);

      // Soft moving blue neon glow orb
      const orb1X = width * (0.25 + Math.sin(sweepOffset * 2.1) * 0.08);
      const orb1Y = height * (0.3 + Math.cos(sweepOffset * 1.7) * 0.06);
      const orbGrad = ctx.createRadialGradient(orb1X, orb1Y, 0, orb1X, orb1Y, isMobile ? 200 : 340);
      orbGrad.addColorStop(0, 'rgba(56, 189, 248, 0.10)');
      orbGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = orbGrad;
      ctx.fillRect(0, 0, width, height);

      // Blue & silver starlight particles (halo without expensive shadowBlur)
      for (const p of particles) {
        p.x += p.vx * p.depth;
        p.y += p.vy * p.depth;
        p.phase += p.twinkleSpeed;

        if (p.y < -16) p.y = height + 16;
        if (p.x < -16) p.x = width + 16;
        if (p.x > width + 16) p.x = -16;

        const twinkle = 0.45 + 0.55 * Math.sin(p.phase);
        const currentAlpha = Math.max(0.08, p.alpha * twinkle);

        if (p.isStar) {
          ctx.globalAlpha = currentAlpha * 0.25;
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 3.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = currentAlpha;
          ctx.fillStyle = '#e0f2fe';
          const arm = p.radius * 2.7;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - arm);
          ctx.lineTo(p.x + 0.8, p.y - 0.8);
          ctx.lineTo(p.x + arm, p.y);
          ctx.lineTo(p.x + 0.8, p.y + 0.8);
          ctx.lineTo(p.x, p.y + arm);
          ctx.lineTo(p.x - 0.8, p.y + 0.8);
          ctx.lineTo(p.x - arm, p.y);
          ctx.lineTo(p.x - 0.8, p.y - 0.8);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.globalAlpha = currentAlpha;
          ctx.fillStyle = p.depth > 0.85 ? '#bae6fd' : '#60a5fa';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
    };
  }, [dataSaverMode]);

  return (
    <div
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none"
      aria-hidden="true"
    >
      {/* Original uploaded blue banknote background preserving colors and crisp detail */}
      <div
        className={`absolute inset-0 bg-cover bg-center bg-no-repeat ${
          dataSaverMode ? '' : 'animate-banknote-drift'
        }`}
        style={{
          backgroundImage: `url("${BANKNOTE_IMAGE_PATH}")`,
        }}
      />

      {/* Balanced dark sapphire translucent scrim preserving banknote character */}
      <div
        className={`absolute inset-0 bg-gradient-to-b ${activeTheme.overlayGradient} transition-colors duration-700`}
      />

      {/* Real-time animated blue starlight, particles & banknote sheen */}
      <canvas
        ref={canvasRef}
        data-testid="banknote-ambient-canvas"
        className="absolute inset-0 w-full h-full"
      />
    </div>
  );
};
