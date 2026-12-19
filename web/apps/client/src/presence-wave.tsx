import { useEffect, useRef } from 'react';
import type { Presence } from '@kitbox/shared';

// Sample a rippling surface in perspective. Each row follows a different
// cross-section, so crests twist and pass one another as the waves travel.
function drawSurface(ctx: CanvasRenderingContext2D, width: number, height: number,
  time: number, energy: number, ripple: number) {
  ctx.clearRect(0, 0, width, height);
  const pitch = Math.max(5, width / 230);
  const span = Math.min(14, 7 + width / 180);
  const rows = Math.min(36, Math.round(height / 8));
  for (let row = 0; row <= rows; row++) {
    const depth = row / rows;
    const step = pitch * (.78 + .31 * depth);
    const radius = Math.min(1.65, pitch * .2) * (.68 + .46 * depth);
    const light = Math.sin(depth * Math.PI);
    ctx.globalAlpha = .06 + .47 * light ** 2 + .25 * depth ** 8;
    ctx.beginPath();
    for (let x = width / 2 - Math.ceil(width / (2 * step)) * step; x <= width + step; x += step) {
      const u = (x / width - .5) * span;
      const crest = Math.sin(u - time * 1.35 + depth * 3.6);
      const counter = Math.sin(u * 1.52 + time * .91 - depth * 2.8);
      const detail = Math.sin(u * 2.4 - time * 2.1 + depth * 5);
      const distance = Math.abs(x / width - .5) * 2;
      const pulse = Math.exp(-((distance - ripple) ** 2) * 32);
      const swell = .61 * crest + .31 * counter + .08 * detail;
      const y = height * (.5 + (depth - .5) * .26 + (.19 + .13 * energy) * swell
        - .08 * pulse * light);
      const dot = radius * (1 + .48 * pulse + .18 * energy * crest);
      ctx.moveTo(x + dot, y);
      ctx.arc(x, y, dot, 0, 2 * Math.PI);
    }
    ctx.fill();
  }
}

export function PresenceWave({ state }: { state: Presence['state'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const motion = useRef({ time: 0, energy: 0 });
  useEffect(() => {
    const node = canvas.current!;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const working = state === 'working';
    const surface = motion.current;
    const initialEnergy = surface.energy;
    let elapsed = 0;
    let last = 0;
    let frame = 0;
    let width = 0;
    let height = 0;

    const render = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, .08) : 0;
      last = now;
      elapsed += dt;
      const progress = reduced.matches ? 1 : Math.min(1, elapsed / 1.5);
      const eased = progress * progress * (3 - 2 * progress);
      surface.energy = initialEnergy + (Number(working) - initialEnergy) * eased;
      surface.time += dt * surface.energy;
      // One outward pulse marks completion, then the surface comes to rest.
      const ripple = state === 'finished' ? progress * 1.6 : -1;
      ctx.fillStyle = getComputedStyle(node).color;
      drawSurface(ctx, width, height, surface.time, surface.energy, ripple);
      if (!reduced.matches && (working || progress < 1)) frame = requestAnimationFrame(render);
    };

    const refresh = () => {
      cancelAnimationFrame(frame);
      if (document.hidden) return;
      width = node.clientWidth;
      height = node.clientHeight;
      const scale = Math.min(devicePixelRatio, 2);
      node.width = width * scale;
      node.height = height * scale;
      ctx.scale(scale, scale);
      last = 0;
      render(performance.now());
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(node);
    reduced.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [state]);
  return <canvas ref={canvas} aria-hidden="true" />;
}
