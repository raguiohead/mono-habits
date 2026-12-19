import { describe, it, expect } from 'vitest';
import {
  calculateStreak,
  calculateBestStreak,
  getHabitsForDay,
  calculateDailyProgress,
  generateHeatmapDays,
  calculateRetentionRate,
  getBestStreak,
  getBestCurrentStreak,
  aggregateBuckets,
  getBucketSize,
  countPerfectDays
} from '@/lib/analytics';
import { monolithState } from '@/lib/monolith';
import { buildWeeklySummary } from '@/lib/weeklySummary';
import { type Habit, type LogsMap } from '@/types/habit';

describe('analytics', () => {
  const sampleHabit: Habit = {
    id: 'habit-test-1',
    title: 'Leitura',
    category: 'Estudo',
    icon: 'book',
    frequency: [0, 1, 2, 3, 4, 5, 6],
    archived: false,
    createdAt: new Date(2025, 0, 1).getTime()
  };

  it('calcula streak ativo quando concluído hoje', () => {
    const today = new Date(2026, 9, 14);
    const logs: LogsMap = {
      '2026-10-14': ['habit-test-1'],
      '2026-10-13': ['habit-test-1'],
      '2026-10-12': ['habit-test-1']
    };

    const streak = calculateStreak(sampleHabit, logs, today);
    expect(streak).toBe(3);
  });

  it('mantém o streak de ontem se hoje ainda não foi marcado', () => {
    const today = new Date(2026, 9, 14);
    const logs: LogsMap = {
      '2026-10-13': ['habit-test-1'],
      '2026-10-12': ['habit-test-1']
    };

    const streak = calculateStreak(sampleHabit, logs, today);
    expect(streak).toBe(2);
  });

  it('zera o streak se houve quebra de consistência em dias programados', () => {
    const today = new Date(2026, 9, 14);
    const logs: LogsMap = {
      '2026-10-12': ['habit-test-1']
    };

    const streak = calculateStreak(sampleHabit, logs, today);
    expect(streak).toBe(0);
  });

  it('calcula porcentagem de progresso diário corretamente', () => {
    const habits: Habit[] = [
      { ...sampleHabit, id: 'h1' },
      { ...sampleHabit, id: 'h2' }
    ];

    expect(calculateDailyProgress(habits, ['h1'])).toBe(50);
    expect(calculateDailyProgress(habits, ['h1', 'h2'])).toBe(100);
    expect(calculateDailyProgress(habits, [])).toBe(0);
    expect(calculateDailyProgress([], [])).toBe(0);
  });

  it('filtra hábitos agendados para o dia da semana', () => {
    const habitWeekdayOnly: Habit = {
      ...sampleHabit,
      id: 'h-weekday',
      frequency: [1, 2, 3, 4, 5]
    };
    const habitWeekendOnly: Habit = {
      ...sampleHabit,
      id: 'h-weekend',
      frequency: [0, 6]
    };

    const mondayHabits = getHabitsForDay([habitWeekdayOnly, habitWeekendOnly], 1);
    expect(mondayHabits.map((h) => h.id)).toEqual(['h-weekday']);

    const sundayHabits = getHabitsForDay([habitWeekdayOnly, habitWeekendOnly], 0);
    expect(sundayHabits.map((h) => h.id)).toEqual(['h-weekend']);
  });

  it('gera 91 dias de heatmap com ratios calculados', () => {
    const today = new Date(2026, 9, 14);
    const habits = [sampleHabit];
    const logs: LogsMap = {
      '2026-10-14': ['habit-test-1']
    };

    const heatmap = generateHeatmapDays(habits, logs, today, 91);
    expect(heatmap.length).toBe(91);
    const todayCell = heatmap[heatmap.length - 1];
    expect(todayCell.key).toBe('2026-10-14');
    expect(todayCell.ratio).toBe(1);
  });

  it('calcula taxa de retenção dos últimos 30 dias', () => {
    const today = new Date(2026, 9, 14);
    const habits = [sampleHabit];
    const logs: LogsMap = {
      '2026-10-14': ['habit-test-1'],
      '2026-10-13': ['habit-test-1']
    };

    const heatmap = generateHeatmapDays(habits, logs, today, 91);
    const rate = calculateRetentionRate(heatmap, 30);
    expect(rate).toBeGreaterThan(0);
  });

  describe('calculateBestStreak e getBestStreak', () => {
    it('calcula melhor sequência para sequência simples', () => {
      const today = new Date(2026, 9, 14);
      const habit: Habit = {
        ...sampleHabit,
        id: 'h-simple',
        createdAt: new Date(2026, 9, 10).getTime()
      };
      const logs: LogsMap = {
        '2026-10-10': ['h-simple'],
        '2026-10-11': ['h-simple'],
        '2026-10-12': ['h-simple'],
        '2026-10-13': ['h-simple'],
        '2026-10-14': ['h-simple']
      };

      expect(calculateStreak(habit, logs, today)).toBe(5);
      expect(calculateBestStreak(habit, logs, today)).toBe(5);
    });

    it('calcula melhor sequência com lacunas mantendo o recorde histórico', () => {
      const today = new Date(2026, 9, 20);
      const habit: Habit = {
        ...sampleHabit,
        id: 'h-gaps',
        createdAt: new Date(2026, 9, 1).getTime()
      };
      // Sequência de 4 dias (10 a 13), lacuna (14 a 18), sequência atual de 2 dias (19 e 20)
      const logs: LogsMap = {
        '2026-10-10': ['h-gaps'],
        '2026-10-11': ['h-gaps'],
        '2026-10-12': ['h-gaps'],
        '2026-10-13': ['h-gaps'],
        // 14 a 18 não concluídos
        '2026-10-19': ['h-gaps'],
        '2026-10-20': ['h-gaps']
      };

      expect(calculateStreak(habit, logs, today)).toBe(2);
      expect(calculateBestStreak(habit, logs, today)).toBe(4);
    });

    it('calcula melhor sequência com frequência parcial (dias não agendados não quebram nem somam)', () => {
      // 2026-10-12 (Seg = 1), 14 (Qua = 3), 16 (Sex = 5)
      // 2026-10-19 (Seg = 1) não feito
      // 2026-10-21 (Qua = 3) feito
      const today = new Date(2026, 9, 21);
      const habit: Habit = {
        ...sampleHabit,
        id: 'h-partial',
        frequency: [1, 3, 5], // Seg, Qua, Sex
        createdAt: new Date(2026, 9, 10).getTime()
      };
      const logs: LogsMap = {
        '2026-10-12': ['h-partial'],
        '2026-10-14': ['h-partial'],
        '2026-10-16': ['h-partial'],
        // 2026-10-19 (Seg) quebrou
        '2026-10-21': ['h-partial'] // Hoje (Qua)
      };

      expect(calculateStreak(habit, logs, today)).toBe(1);
      expect(calculateBestStreak(habit, logs, today)).toBe(3);
    });

    it('calcula corretamente para hábito recém-criado', () => {
      const today = new Date(2026, 9, 14);
      const newHabit: Habit = {
        ...sampleHabit,
        id: 'h-new',
        createdAt: today.getTime()
      };

      // Sem logs
      expect(calculateStreak(newHabit, {}, today)).toBe(0);
      expect(calculateBestStreak(newHabit, {}, today)).toBe(0);

      // Concluído hoje
      const logsToday: LogsMap = {
        '2026-10-14': ['h-new']
      };
      expect(calculateStreak(newHabit, logsToday, today)).toBe(1);
      expect(calculateBestStreak(newHabit, logsToday, today)).toBe(1);
    });

    it('calcula corretamente para hábito antigo sem logs', () => {
      const today = new Date(2026, 9, 14);
      const habitNoLogs: Habit = {
        ...sampleHabit,
        id: 'h-empty',
        createdAt: new Date(2026, 8, 1).getTime()
      };

      expect(calculateStreak(habitNoLogs, {}, today)).toBe(0);
      expect(calculateBestStreak(habitNoLogs, {}, today)).toBe(0);
    });

    it('preserva melhor sequência quando hoje ainda não foi marcado', () => {
      const today = new Date(2026, 9, 14);
      const habit: Habit = {
        ...sampleHabit,
        id: 'h-pending',
        createdAt: new Date(2026, 9, 10).getTime()
      };
      const logs: LogsMap = {
        '2026-10-11': ['h-pending'],
        '2026-10-12': ['h-pending'],
        '2026-10-13': ['h-pending']
      };

      expect(calculateStreak(habit, logs, today)).toBe(3);
      expect(calculateBestStreak(habit, logs, today)).toBe(3);
    });

    it('distingue melhor ofensiva histórica de melhor ofensiva atual no conjunto de hábitos', () => {
      const today = new Date(2026, 9, 20);
      const habitA: Habit = {
        ...sampleHabit,
        id: 'ha',
        createdAt: new Date(2026, 9, 1).getTime()
      };
      const habitB: Habit = {
        ...sampleHabit,
        id: 'hb',
        createdAt: new Date(2026, 9, 1).getTime()
      };

      // Habit A: atual 2, melhor 2
      // Habit B: histórico de 6 dias (01 a 06), depois quebrou e hoje está zerado (0)
      const logs: LogsMap = {
        '2026-10-19': ['ha'],
        '2026-10-20': ['ha'],
        '2026-10-01': ['hb'],
        '2026-10-02': ['hb'],
        '2026-10-03': ['hb'],
        '2026-10-04': ['hb'],
        '2026-10-05': ['hb'],
        '2026-10-06': ['hb']
      };

      // A maior melhor ofensiva histórica é do habitB (6 dias)
      expect(getBestStreak([habitA, habitB], logs, today)).toBe(6);
      // A maior ofensiva atual ativa é do habitA (2 dias)
      expect(getBestCurrentStreak([habitA, habitB], logs, today)).toBe(2);
    });
  });

  describe('grafo', () => {
    const habits: Habit[] = [
      { ...sampleHabit, id: 'a' },
      { ...sampleHabit, id: 'b' }
    ];
    const today = new Date(2025, 5, 15);

    it('define o tamanho do bloco por período', () => {
      expect([7, 15, 30, 90, 365].map((r) => getBucketSize(r as 7))).toEqual([1, 1, 1, 7, 30]);
    });

    it('agrupa a partir do dia mais recente', () => {
      const days = generateHeatmapDays(habits, { '2025-06-15': ['a', 'b'] }, today, 15);
      const buckets = aggregateBuckets(days, 7);
      expect(buckets).toHaveLength(3);
      expect(buckets[2].endKey).toBe('2025-06-15');
      expect(buckets[2].completedCount).toBe(2);
      expect(buckets[2].scheduledCount).toBe(14);
      expect(buckets[0].startKey).toBe(days[0].key);
    });

    it('conta dias perfeitos', () => {
      const logs: LogsMap = { '2025-06-15': ['a', 'b'], '2025-06-14': ['a'] };
      const days = generateHeatmapDays(habits, logs, today, 7);
      expect(countPerfectDays(days)).toBe(1);
    });
  });

  describe('data de criação para hábitos Construir e quantidade', () => {
    it('não conta dias anteriores à criação de hábito Construir na grade, taxa, dias perfeitos e Monólito', () => {
      const today = new Date(2025, 5, 18, 12); // 2025-06-18 (quarta)
      const oldAvoid: Habit = {
        ...sampleHabit,
        id: 'avoid-1',
        kind: 'avoid',
        createdAt: new Date(2025, 5, 10, 9).getTime() // 10/06
      };
      const newBuild: Habit = {
        ...sampleHabit,
        id: 'build-new',
        kind: 'build',
        createdAt: new Date(2025, 5, 18, 10).getTime() // criado hoje (18/06)
      };

      const days = generateHeatmapDays([oldAvoid, newBuild], { '2025-06-18': ['build-new'] }, today, 30);
      const beforeAvoid = days.find((d) => d.key === '2025-06-09')!;
      const beforeNewBuild = days.find((d) => d.key === '2025-06-17')!;
      const onCreationDay = days.find((d) => d.key === '2025-06-18')!;

      // Antes de ambos existirem: 0/0
      expect(beforeAvoid).toMatchObject({ scheduledCount: 0, completedCount: 0, ratio: 0 });
      // Antes de build-new existir: apenas oldAvoid (1/1)
      expect(beforeNewBuild).toMatchObject({ scheduledCount: 1, completedCount: 1, ratio: 1 });
      // No dia da criação: ambos entram (2/2)
      expect(onCreationDay).toMatchObject({ scheduledCount: 2, completedCount: 2, ratio: 1 });

      // Taxa de 30d e dias perfeitos não caem por causa do hábito novo
      expect(calculateRetentionRate(days, 30)).toBe(100);
      expect(countPerfectDays(days)).toBe(9); // 10/06 a 18/06

      // Monólito permanece Nítido (clarity 3) mesmo quando o hábito novo ainda não foi marcado hoje
      const monolithPendingToday = monolithState({ habits: [oldAvoid, newBuild], logs: {}, today });
      expect(monolithPendingToday.weekRate).toBe(88); // 7/8 (6 dias 1/1 + hoje 1/2)
      expect(monolithPendingToday.clarity).toBe(3);
    });

    it('hábito de quantidade recém-criado também só entra a partir da criação (grade, taxa e resumo semanal)', () => {
      const today = new Date(2025, 5, 18, 12); // 2025-06-18 (quarta)
      const oldBuild: Habit = {
        ...sampleHabit,
        id: 'old-build',
        createdAt: new Date(2025, 5, 16, 8).getTime() // segunda 16/06
      };
      const newAmount: Habit = {
        ...sampleHabit,
        id: 'water',
        kind: 'build',
        amountGoal: { type: 'count', target: 8, unit: 'copos' },
        createdAt: new Date(2025, 5, 18, 11).getTime() // quarta 18/06
      };
      const logs: LogsMap = {
        '2025-06-16': ['old-build'],
        '2025-06-17': ['old-build'],
        '2025-06-18': ['old-build', 'water']
      };

      const days = generateHeatmapDays([oldBuild, newAmount], logs, today, 30);
      expect(days.find((d) => d.key === '2025-06-15')).toMatchObject({ scheduledCount: 0, completedCount: 0 });
      expect(days.find((d) => d.key === '2025-06-17')).toMatchObject({ scheduledCount: 1, completedCount: 1, ratio: 1 });
      expect(days.find((d) => d.key === '2025-06-18')).toMatchObject({ scheduledCount: 2, completedCount: 2, ratio: 1 });
      expect(calculateRetentionRate(days, 30)).toBe(100);
      expect(countPerfectDays(days)).toBe(3);

      // Resumo semanal da semana atual (seg 16 e ter 17 encerrados): water criado na quarta não entra
      const summary = buildWeeklySummary([oldBuild, newAmount], logs, '2025-06-16', { today });
      expect(summary.rate).toBe(100);
    });

    it('hábito legado sem createdAt confiável (0) continua contando normalmente', () => {
      const today = new Date(2025, 5, 18, 12);
      const legacy: Habit = { ...sampleHabit, id: 'legacy', createdAt: 0 };
      const days = generateHeatmapDays([legacy], { '2025-06-18': ['legacy'] }, today, 3);
      expect(days.map((d) => [d.scheduledCount, d.completedCount])).toEqual([
        [1, 0],
        [1, 0],
        [1, 1]
      ]);
    });
  });
});
