export interface HabitIconMeta {
  key: string;
  label: string;
}

/**
 * Chaves e rótulos oficiais dos ícones de hábito do MONO // HABITS.
 * Mantido em src/lib sem dependência de React/lucide-react para reuso no app e no MCP.
 */
export const HABIT_ICON_LIST: readonly HabitIconMeta[] = [
  { key: 'target', label: 'Foco' },
  { key: 'book', label: 'Leitura' },
  { key: 'dumbbell', label: 'Treino' },
  { key: 'droplets', label: 'Água' },
  { key: 'brain', label: 'Mente' },
  { key: 'zap', label: 'Energia' },
  { key: 'code', label: 'Código' },
  { key: 'pen', label: 'Escrita' },
  { key: 'coffee', label: 'Rotina' },
  { key: 'heart', label: 'Saúde' },
  { key: 'clock', label: 'Tempo' },
  { key: 'briefcase', label: 'Trabalho' },
  { key: 'music', label: 'Música' },
  { key: 'feather', label: 'Leveza' },
  { key: 'activity', label: 'Movimento' },
  { key: 'award', label: 'Meta' }
] as const;

export const HABIT_ICON_KEYS = [
  'target',
  'book',
  'dumbbell',
  'droplets',
  'brain',
  'zap',
  'code',
  'pen',
  'coffee',
  'heart',
  'clock',
  'briefcase',
  'music',
  'feather',
  'activity',
  'award'
] as const;

export type HabitIconKey = (typeof HABIT_ICON_KEYS)[number];

const HABIT_ICON_KEY_SET = new Set<string>(HABIT_ICON_KEYS);

export function isValidHabitIcon(value: unknown): value is HabitIconKey {
  return typeof value === 'string' && HABIT_ICON_KEY_SET.has(value);
}
