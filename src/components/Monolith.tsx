import React from 'react';
import {
  buildMonolithGeometry,
  clampMonolithLevel,
  CLARITY_OPACITY,
  type MonolithClarity
} from '@/lib/monolith';

const LAYER_FILL: Record<0 | 1 | 2 | 3 | 4 | 5, string> = {
  0: 'var(--monolith-layer-1)',
  1: 'var(--monolith-layer-2)',
  2: 'var(--monolith-layer-3)',
  3: 'var(--monolith-layer-4)',
  4: 'var(--monolith-layer-5)',
  5: 'var(--color-fg)'
};

export interface MonolithProps {
  level: number;
  clarity: MonolithClarity;
  size?: number;
  label?: string;
  decorative?: boolean;
  className?: string;
}

/**
 * Peça geométrica monocromática do Monólito em SVG puro.
 * Camadas construídas são sólidas (escala zinc, camada mais nova em `--color-fg`) com opacidade pela
 * faixa de `clarity`; camadas futuras aparecem como contornos vazados para preservar leitura sem depender só de cor.
 */
export const Monolith: React.FC<MonolithProps> = ({
  level,
  clarity,
  size = 160,
  label,
  decorative = false,
  className
}) => {
  const safeLevel = clampMonolithLevel(level);
  const { viewBox, plinth, layers } = buildMonolithGeometry(safeLevel);
  const filledLayers = layers.filter((l) => l.filled);
  const emptyLayers = layers.filter((l) => !l.filled);
  const opacity = CLARITY_OPACITY[clarity];

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewBox} ${viewBox}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      data-monolith-level={safeLevel}
      data-monolith-clarity={clarity}
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': label ?? `Monólito nível ${safeLevel}` })}
    >
      {/* Plinto de base sempre visível */}
      <rect
        data-monolith-plinth="true"
        x={plinth.x}
        y={plinth.y}
        width={plinth.width}
        height={plinth.height}
        rx={plinth.rx}
        fill="var(--monolith-base)"
      />

      {/* Contornos vazados das camadas ainda não construídas */}
      {emptyLayers.length > 0 && (
        <g data-monolith-slots="true">
          {emptyLayers.map((l) => (
            <rect
              key={l.index}
              x={l.x}
              y={l.y}
              width={l.width}
              height={l.height}
              rx={l.rx}
              fill="none"
              stroke="var(--monolith-ghost)"
              strokeWidth={1.5}
            />
          ))}
        </g>
      )}

      {/* Camadas construídas com escala zinc e opacidade pela nitidez semanal */}
      {filledLayers.length > 0 && (
        <g data-monolith-layers="true" opacity={opacity}>
          {filledLayers.map((l) => (
            <rect
              key={l.index}
              data-newest={l.isNewest ? 'true' : undefined}
              x={l.x}
              y={l.y}
              width={l.width}
              height={l.height}
              rx={l.rx}
              fill={LAYER_FILL[l.toneIndex!]}
            />
          ))}
        </g>
      )}
    </svg>
  );
};
