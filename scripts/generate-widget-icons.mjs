#!/usr/bin/env node
/**
 * Gera os 16 ícones de hábito (HABIT_ICONS em src/components/HabitIcon.tsx)
 * como Android VectorDrawable em android/app/src/main/res/drawable/ic_habit_<key>.xml
 * diretamente a partir dos SVGs do pacote lucide-react já instalado em node_modules.
 *
 * Uso: node scripts/generate-widget-icons.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LUCIDE_ICONS_DIR = path.join(ROOT, 'node_modules/lucide-react/dist/esm/icons');
const OUT_DIR = path.join(ROOT, 'android/app/src/main/res/drawable');

/** Mapeamento 1:1 com HABIT_ICONS de src/components/HabitIcon.tsx */
const ICON_MAP = [
  ['target', 'target'],
  ['book', 'book-open'],
  ['dumbbell', 'dumbbell'],
  ['droplets', 'droplets'],
  ['brain', 'brain'],
  ['zap', 'zap'],
  ['code', 'code'],
  ['pen', 'pen-tool'],
  ['coffee', 'coffee'],
  ['heart', 'heart'],
  ['clock', 'clock'],
  ['briefcase', 'briefcase'],
  ['music', 'music'],
  ['feather', 'feather'],
  ['activity', 'activity'],
  ['award', 'award']
];

function fmt(n) {
  return Number(n.toFixed(3)).toString();
}

function nodeToPathData([tag, attrs]) {
  if (tag === 'path') {
    return attrs.d;
  }
  if (tag === 'circle') {
    const cx = Number(attrs.cx);
    const cy = Number(attrs.cy);
    const r = Number(attrs.r);
    return `M${fmt(cx - r)},${fmt(cy)}a${fmt(r)},${fmt(r)} 0 1,0 ${fmt(r * 2)},0a${fmt(r)},${fmt(r)} 0 1,0 -${fmt(r * 2)},0`;
  }
  if (tag === 'rect') {
    const x = Number(attrs.x ?? 0);
    const y = Number(attrs.y ?? 0);
    const w = Number(attrs.width);
    const h = Number(attrs.height);
    const rx = Number(attrs.rx ?? attrs.ry ?? 0);
    const ry = Number(attrs.ry ?? attrs.rx ?? 0);
    if (rx > 0 || ry > 0) {
      return [
        `M${fmt(x + rx)},${fmt(y)}`,
        `h${fmt(w - 2 * rx)}`,
        `a${fmt(rx)},${fmt(ry)} 0 0,1 ${fmt(rx)},${fmt(ry)}`,
        `v${fmt(h - 2 * ry)}`,
        `a${fmt(rx)},${fmt(ry)} 0 0,1 -${fmt(rx)},${fmt(ry)}`,
        `h-${fmt(w - 2 * rx)}`,
        `a${fmt(rx)},${fmt(ry)} 0 0,1 -${fmt(rx)},-${fmt(ry)}`,
        `v-${fmt(h - 2 * ry)}`,
        `a${fmt(rx)},${fmt(ry)} 0 0,1 ${fmt(rx)},-${fmt(ry)}`,
        'Z'
      ].join('');
    }
    return `M${fmt(x)},${fmt(y)}h${fmt(w)}v${fmt(h)}h-${fmt(w)}Z`;
  }
  if (tag === 'line') {
    return `M${attrs.x1},${attrs.y1}L${attrs.x2},${attrs.y2}`;
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const pts = String(attrs.points).trim().split(/\s+/);
    const body = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p}`).join('');
    return tag === 'polygon' ? `${body}Z` : body;
  }
  throw new Error(`Elemento SVG não suportado: ${tag}`);
}

function readIconNodes(lucideFile) {
  const fullPath = path.join(LUCIDE_ICONS_DIR, `${lucideFile}.js`);
  const source = fs.readFileSync(fullPath, 'utf8');
  const match = source.match(/const __iconNode = (\[[\s\S]*?\]);/);
  if (!match) {
    throw new Error(`Não foi possível extrair __iconNode de ${fullPath}`);
  }
  // Converte objeto JS simples para JSON válido (chaves sem aspas)
  const jsonText = match[1].replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
  return JSON.parse(jsonText);
}

function buildVectorXml(key, lucideFile, paths) {
  const pathLines = paths
    .map(
      (d) => `    <path
        android:fillColor="#00000000"
        android:pathData="${d}"
        android:strokeColor="@color/widget_icon"
        android:strokeLineCap="round"
        android:strokeLineJoin="round"
        android:strokeWidth="2" />`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por scripts/generate-widget-icons.mjs a partir do Lucide (${lucideFile}) -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
${pathLines}
</vector>
`;
}

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const [key, lucideFile] of ICON_MAP) {
  const nodes = readIconNodes(lucideFile);
  const paths = nodes.map(nodeToPathData);
  const xml = buildVectorXml(key, lucideFile, paths);
  const outFile = path.join(OUT_DIR, `ic_habit_${key}.xml`);
  fs.writeFileSync(outFile, xml, 'utf8');
}

console.log(`Gerados ${ICON_MAP.length} VectorDrawables em ${path.relative(ROOT, OUT_DIR)}`);
