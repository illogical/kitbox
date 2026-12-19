import { useEffect, useRef } from 'react';
import type { Presence } from '@kitbox/shared';

// A dotted landscape inspired by the panel. Only profile events change its shape.
export function PresenceWave({ state }: { state: Presence['state'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!;
    const context = node.getContext('2d');
    if (!context) return;
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = node;
      const scale = Math.min(devicePixelRatio, 2);
      node.width = width * scale;
      node.height = height * scale;
      context.scale(scale, scale);
      context.fillStyle = getComputedStyle(node).color;
      const pitch = Math.max(5, width / 195);
      const amplitude = state === 'working' ? .38 : state === 'finished' ? .16 : .26;
      for (let row = 0; row < 37; row++) {
        const depth = row / 36;
        context.globalAlpha = .78 * (1 - depth) ** 1.6;
        context.beginPath();
        for (let x = 0; x < width; x += pitch) {
          const t = width < 600 ? 1 + x / width * 9 : x / width * 12;
          const swell = Math.sin(t - depth * 3) * .68 + Math.sin(1.62 * t + depth * 2) * .32;
          const y = height * (.37 + amplitude * swell + .36 * depth);
          const radius = Math.min(1.55, pitch * .21) * (1 - depth * .45);
          context.moveTo(x + radius, y);
          context.arc(x, y, radius, 0, 2 * Math.PI);
        }
        context.fill();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [state]);
  return <canvas ref={canvas} key={state} aria-hidden="true" />;
}
