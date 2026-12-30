import { describe, expect, it } from 'vitest';
import { getHeatmapCellClass, getHeatmapTextClass } from '@/lib/analytics';

/** Hex da paleta do Tailwind usada pela grade */
const PALETTE: Record<string, string> = {
  white: '#ffffff',
  'zinc-50': '#fafafa',
  'zinc-100': '#f4f4f5',
  'zinc-200': '#e4e4e7',
  'zinc-300': '#d4d4d8',
  'zinc-400': '#a1a1aa',
  'zinc-500': '#71717a',
  'zinc-600': '#52525b',
  'zinc-700': '#3f3f46',
  'zinc-900': '#18181b',
  'zinc-950': '#09090b'
};

const color = (classes: string, prefix: 'bg' | 'text') => {
  const name = classes.split(' ').find((c) => c.startsWith(`${prefix}-`))?.slice(prefix.length + 1);
  const hex = name ? PALETTE[name] : undefined;
  if (!hex) throw new Error(`cor ${prefix} desconhecida em "${classes}"`);
  return hex;
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('número do dia na grade de consistência', () => {
  // Um valor por faixa, mais os limites entre elas
  const ratios = [0, 0.25, 0.35, 0.36, 0.5, 0.7, 0.71, 0.75, 0.99, 1];

  for (const darkMode of [false, true]) {
    it.each(ratios)(`tem contraste AA no tema ${darkMode ? 'escuro' : 'claro'} com %s de conclusão`, (ratio) => {
      const bg = color(getHeatmapCellClass(ratio, darkMode), 'bg');
      const text = color(getHeatmapTextClass(ratio, darkMode), 'text');
      expect(contrast(bg, text)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
