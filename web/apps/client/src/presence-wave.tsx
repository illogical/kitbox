import { useEffect, useRef } from 'react';
import type { Presence } from '@kitbox/shared';

// Sample a rippling surface in perspective. Each row follows a different
// cross-section, so crests twist and pass one another as the waves travel.
function drawSurface(ctx: CanvasRenderingContext2D, width: number, height: number,
  time: number, energy: number, ripple: number, toggle: number, level: number, opacity = 1) {
  const pitch = Math.max(5, width / 230);
  const span = Math.min(14, 7 + width / 180);
  const rows = Math.min(36, Math.round(height / 8));
  for (let row = 0; row <= rows; row++) {
    const depth = row / rows;
    const step = pitch * (.78 + .31 * depth);
    const radius = Math.min(1.65, pitch * .2) * (.68 + .46 * depth);
    const light = Math.sin(depth * Math.PI);
    ctx.globalAlpha = opacity * (.06 + .47 * light ** 2 + .25 * depth ** 8);
    ctx.beginPath();
    for (let x = width / 2 - Math.ceil(width / (2 * step)) * step; x <= width + step; x += step) {
      const u = (x / width - .5) * span;
      const crest = Math.sin(u - time * 1.35 + depth * 3.6);
      const counter = Math.sin(u * 1.52 + time * .91 - depth * 2.8);
      const detail = Math.sin(u * 2.4 - time * 2.1 + depth * 5);
      const distance = Math.abs(x / width - .5) * 2;
      const pulse = Math.exp(-((distance - ripple) ** 2) * 32);
      // Start sends a pair of crests outward. Stop gathers a single trough inward.
      const offset = distance - Math.abs(toggle) + (depth - .5) * .1;
      const front = Math.exp(-42 * offset ** 2);
      const impulse = toggle > 0 ? front * Math.cos(19 * offset) : -front;
      const voice = level * Math.sin(distance * 12 - time * 4 + depth * 2);
      const swell = .61 * crest + .31 * counter + .08 * detail;
      const y = height * (.5 + (depth - .5) * .26 + (.19 + .13 * energy) * swell
        - light * (.08 * pulse + .15 * impulse + .13 * voice));
      const dot = radius * (1 + .48 * pulse + .18 * energy * crest + .9 * front + .45 * level);
      ctx.moveTo(x + dot, y);
      ctx.arc(x, y, dot, 0, 2 * Math.PI);
    }
    ctx.fill();
  }
}

interface WaveProps {
  state: Presence['state'];
  active: boolean;
  readLevel?: () => number;
  readReplyLevel?: () => number | undefined;
}

export function PresenceWave({ state, active, readLevel, readReplyLevel }: WaveProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const motion = useRef({
    time: 0, energy: 0, level: 0, replyTime: 0, replyLevel: 0, active: false, toggledAt: -Infinity,
    state, changedAt: -Infinity,
  });
  useEffect(() => {
    const node = canvas.current!;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const working = !active && state === 'working';
    const surface = motion.current;
    const initialEnergy = surface.energy;
    if (surface.active !== active) {
      surface.active = active;
      surface.toggledAt = performance.now();
      surface.level = 0;
      surface.replyLevel = 0;
      surface.replyTime = 0;
    }
    if (surface.state !== state) {
      surface.state = state;
      surface.changedAt = performance.now();
    }
    let settled = false;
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
      const target = active && !reduced.matches ? readLevel?.() ?? 0 : 0;
      const tau = target > surface.level ? .045 : .18;
      surface.level += (target - surface.level) * (1 - Math.exp(-dt / tau));
      if (surface.level < .005) surface.level = 0;
      surface.time += dt * (surface.energy + surface.level * 1.8);
      const reply = active && !reduced.matches ? readReplyLevel?.() : undefined;
      if (reply === undefined) surface.replyLevel = 0;
      else {
        const replyTau = reply > surface.replyLevel ? .045 : .18;
        surface.replyLevel += (reply - surface.replyLevel) * (1 - Math.exp(-dt / replyTau));
        if (surface.replyLevel < .005) surface.replyLevel = 0;
      }
      surface.replyTime += dt * surface.replyLevel * 1.8;

      const age = reduced.matches ? Infinity : now - surface.toggledAt;
      const start = Math.min(1, age / 1000);
      const stop = Math.min(1, age / 740);
      const toggle = active ? .14 + 1.36 * start : -1.45 * (1 - stop ** 1.5);
      const replyAge = (now - surface.changedAt) / 1500;
      const ripple = !reduced.matches && state === 'finished' && replyAge < 1 ? replyAge * 1.6 : -1;
      const still = progress === 1 && !working && surface.level === 0 && surface.replyLevel === 0;
      if (!still || !settled || dt === 0) {
        const colors = getComputedStyle(node);
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = colors.color;
        drawSurface(ctx, width, height, surface.time, surface.energy, ripple,
          age < (active ? 1000 : 740) ? toggle : 2, surface.level, Number(colors.getPropertyValue('--presence-opacity') || 1));
        if (surface.replyLevel > 0) {
          ctx.save();
          ctx.translate(0, -height * .11);
          ctx.fillStyle = colors.getPropertyValue('--reply-wave').trim();
          drawSurface(ctx, width, height, surface.replyTime + 1, 0, -1, 2,
            surface.replyLevel, Math.min(1, surface.replyLevel * 2));
          ctx.restore();
        }
      }
      settled = still;
      if (!reduced.matches && (working || progress < 1 || (active && (readLevel || readReplyLevel)))) {
        frame = requestAnimationFrame(render);
      }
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
  }, [state, active, readLevel, readReplyLevel]);
  return <canvas ref={canvas} aria-hidden="true" />;
}
