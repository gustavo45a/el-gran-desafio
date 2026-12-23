'use client';

import { useEffect, useRef } from 'react';
import { drawFurryCharacter } from '@/game/renderer';
import type { CharacterId, PlayerAnimState } from '@/game/types';

interface CharacterPreviewProps {
  character: CharacterId;
  animState?: PlayerAnimState;
  size?: number;
  scale?: number;
}

export function CharacterPreview({
  character,
  animState = 'run',
  size = 86,
  scale = 1.25,
}: CharacterPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    const start = performance.now();

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, size, size);

      // Sombra suave bajo las patas
      ctx.fillStyle = 'rgba(45, 36, 28, 0.14)';
      ctx.beginPath();
      ctx.ellipse(size / 2, size - 12, size * 0.22, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      drawFurryCharacter(
        ctx,
        character,
        size / 2,
        size - 14,
        animState,
        t,
        1,
        1,
        1,
        scale
      );
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [character, animState, size, scale]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size, display: 'block' }}
      aria-hidden="true"
    />
  );
}
