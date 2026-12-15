/** Uma meta semanal e a segunda-feira a partir da qual ela vale */
export interface WeeklyTargetEntry {
  from: string;
  target: number;
}

/** Meta diária de foco com o Pomo: N sessões concluídas ou X minutos focados */
export type PomoGoal = { type: 'sessions'; target: number } | { type: 'minutes'; target: number };

/** Meta diária de quantidade ou tempo: ex. 8 copos ou 30 min */
export type HabitAmountGoal = {
  type: 'count' | 'minutes';
  target: number; // 1..1000
  unit?: string; // até 12 caracteres (usado em 'count')
  step?: number; // 1..100 (padrão: 1 para count, 5 para minutes)
};

/** Período do dia em que o hábito costuma acontecer ('any' = sem horário definido) */
export type HabitPeriod = 'morning' | 'afternoon' | 'evening' | 'any';

/** 'build' = hábito a construir (padrão); 'avoid' = hábito a evitar (lógica invertida) */
export type HabitKind = 'build' | 'avoid';

export interface Habit {
  id: string;
  title: string;
  category: string;
  icon: string;
  hideTitle?: boolean;
  description?: string; // descrição curta opcional (até 140 caracteres); ausente = sem descrição
  cover?: HabitCover; // capa opcional; ausente = sem capa
  featured?: boolean; // destaque no layout bento do Foco (no máximo 2 hábitos)
  period?: HabitPeriod; // ausente em dados antigos = 'any'
  reminderTime?: string; // horário opcional do lembrete ('HH:MM', 24h); ausente = sem lembrete
  kind?: HabitKind; // ausente em dados antigos = 'build'
  pomoGoal?: PomoGoal; // meta diária com o Pomo (ausente = sem meta)
  amountGoal?: HabitAmountGoal; // meta diária de quantidade ou tempo (mutuamente exclusivo com pomoGoal e kind: 'avoid')
  // Meta semanal ("X vezes por semana") em vez de dias fixos; `frequency` é ignorada enquanto ativa
  weeklyTarget?: number; // 1-7: meta mais recente
  weeklyTargetFrom?: string; // segunda-feira ('YYYY-MM-DD') a partir da qual `weeklyTarget` vale
  weeklyTargets?: WeeklyTargetEntry[]; // cronograma de metas, em ordem; guarda o histórico
  frequency: number[]; // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado
  archived?: boolean;
  createdAt: number;
}

export type LogsMap = Record<string, string[]>; // { 'YYYY-MM-DD': ['habit-1', 'habit-2'] }

/** Progresso numérico diário para hábitos com meta de quantidade ou tempo */
export type ProgressMap = Record<string, Record<string, number>>; // { 'YYYY-MM-DD': { 'habit-1': 3 } }

/** Escorregões: hábitos a evitar em que o usuário escorregou em cada dia (o dia vira falha) */
export type SlipsMap = Record<string, string[]>; // { 'YYYY-MM-DD': ['habit-1'] }

/** Dias de graça: hábitos perdoados em cada dia, sem contar como concluídos */
export type GracesMap = Record<string, string[]>; // { 'YYYY-MM-DD': ['habit-1'] }

export interface WeekDay {
  date: Date;
  key: string;
  dayName: string;
  dayNumber: number;
  isToday: boolean;
  isFuture: boolean;
}

export interface HeatmapDay {
  date: Date;
  key: string;
  completedCount: number;
  scheduledCount: number;
  ratio: number;
  /** Hábitos agendados, não concluídos e perdoados por dia de graça */
  gracedCount?: number;
  /** Contagens para a taxa de conclusão (hábitos semanais entram como semana cumprida/falha) */
  rateScheduled?: number;
  rateCompleted?: number;
}

export type TabType = 'today' | 'stats' | 'pomo' | 'manage';

export type PomoKind = 'focus' | 'short' | 'long';

export interface PomoTask {
  id: string; // 'task-<ts>'
  title: string; // 1..200
  notes?: string; // <= 1000
  dueDate?: string; // 'YYYY-MM-DD'
  dueTime?: string; // 'HH:MM' (só com dueDate)
  estimatedPomos: number; // 1..12 (reusar limites de pomoGoals)
  done: boolean;
  doneAt?: number;
  createdAt: number;
  updatedAt: number; // base para merge (LWW) na Fase 2
  order: number; // ordenação manual
  deleted?: boolean; // tombstone (necessário p/ sync bidirecional)
  google?: { listId: string; taskId: string; updated: string }; // Fase 2
}

/** Sessão de Pomodoro registrada (concluída ou interrompida) */
export interface PomoSession {
  id: string;
  kind: PomoKind;
  startedAt: number; // epoch ms
  endedAt: number; // epoch ms
  plannedSeconds: number;
  actualSeconds: number;
  completed: boolean;
  habitId?: string; // hábito vinculado (só sessões de foco)
  taskId?: string; // tarefa vinculada (só sessões de foco)
}

export type GraphRange = 7 | 15 | 30 | 90 | 365;
export type SyncStatus = 'offline' | 'connecting' | 'synced' | 'error';

/** Capa opcional do hábito: padrão geométrico do catálogo (src/lib/covers.ts) ou imagem enviada */
export type HabitCover =
  | { type: 'pattern'; pattern: string; tone: string }
  // data URL JPEG/WebP/PNG reduzida no cliente (sem recorte). x/y (0-1, ponto de enquadramento) e zoom (1-3)
  // definem o recorte exibido; ausentes = centralizada e sem zoom.
  | { type: 'image'; dataUrl: string; x?: number; y?: number; zoom?: number };
