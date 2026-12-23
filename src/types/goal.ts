/** Tipo de meta de longo prazo */
export type GoalKind = 'manual' | 'habit-days' | 'habit-amount' | 'intention';

/** Cadência da meta automática: acumulada no período ou semanal (segunda a domingo) */
export type GoalCadence = 'total' | 'week';

export interface Goal {
  id: string;
  title: string; // 1..120
  note?: string; // <= 280
  habitId?: string; // 1..100 (obrigatório em 'habit-days' e 'habit-amount', opcional nos demais)
  kind: GoalKind;
  target?: number; // 1..100000 (manual, habit-days, habit-amount)
  unit?: string; // 1..12 (opcional em 'manual', ex.: 'livros')
  cadence?: GoalCadence; // 'total' | 'week' (em 'habit-days' e 'habit-amount')
  current?: number; // >= 0 (em 'manual')
  startDate: string; // 'YYYY-MM-DD', startDate <= endDate
  endDate: string; // 'YYYY-MM-DD', startDate <= endDate
  createdAt: number;
  updatedAt: number;
  archived?: boolean;
  doneAt?: number;
}
