import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, setLogLevel } from 'firebase/firestore';
import fs from 'fs';
import path from 'path';
import { DEFAULT_HABITS } from '../../src/lib/storage';
import { fallbackCover, sanitizeHabitCover } from '../../src/lib/covers';
import { sanitizeHabitDescription } from '../../src/lib/habitDescription';
import { normalizePomoGoal } from '../../src/lib/pomoGoals';
import { applyWeeklyTargetChange } from '../../src/lib/weekly';
import { type Habit, type PomoSession, type PomoTask } from '../../src/types/habit';

const PROJECT_ID = 'demo-mono-habits';
const APP_ID = 'mono-habit-tracker';
const OWNER_UID = 'user-owner-1';
const OTHER_UID = 'user-other-2';

// 1x1 PNG transparente válido em base64
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let testEnv: RulesTestEnvironment;

const userDocPath = (uid: string, appId = APP_ID) => `artifacts/${appId}/users/${uid}`;
const subDocPath = (uid: string, col: string, id: string, appId = APP_ID) =>
  `artifacts/${appId}/users/${uid}/${col}/${id}`;

describe('A2 — Regras de Segurança do Firestore (firestore.rules)', () => {
  beforeAll(async () => {
    setLogLevel('error');
    const rules = fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules }
    });
  });

  afterAll(async () => {
    await testEnv?.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  it('permite ao dono criar, ler, atualizar (inclusive legado com merge) e excluir hábitos reais com todos os campos opcionais', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();

    // 1. Hábitos padrão do app (DEFAULT_HABITS)
    for (const h of DEFAULT_HABITS) {
      const ref = doc(db, subDocPath(OWNER_UID, 'habits', h.id));
      await assertSucceeds(setDoc(ref, h));
      await assertSucceeds(getDoc(ref));
    }

    // 2. Hábito completo com descrição, capa padrão, destaque, período, meta Pomo e meta semanal
    const weeklyFields = applyWeeklyTargetChange(undefined, 4, new Date('2026-10-19T12:00:00Z'));
    const richHabit: Habit = {
      id: 'habit-rich',
      title: 'Estudo aprofundado',
      category: 'Intelecto',
      icon: 'book',
      hideTitle: true,
      description: sanitizeHabitDescription('Ler capítulos técnicos com anotações'),
      cover: fallbackCover('habit-rich'),
      featured: true,
      period: 'morning',
      pomoGoal: normalizePomoGoal({ type: 'minutes', target: 45 }),
      ...weeklyFields,
      frequency: [1, 2, 3, 4, 5],
      archived: false,
      createdAt: 1760000000000
    };
    const richRef = doc(db, subDocPath(OWNER_UID, 'habits', richHabit.id));
    await assertSucceeds(setDoc(richRef, richHabit));

    // 3. Hábito com capa de imagem em dataUrl e enquadramento (x, y, zoom) + meta Pomo em sessões
    const imageCover = sanitizeHabitCover({
      type: 'image',
      dataUrl: TINY_PNG_DATA_URL,
      x: 0.4,
      y: 0.6,
      zoom: 1.5
    });
    const imageHabit: Habit = {
      id: 'habit-img',
      title: 'Corrida',
      category: 'Saúde',
      icon: 'activity',
      cover: imageCover,
      period: 'afternoon',
      pomoGoal: normalizePomoGoal({ type: 'sessions', target: 2 }),
      frequency: [0, 2, 4, 6],
      createdAt: 1760000001000
    };
    await assertSucceeds(setDoc(doc(db, subDocPath(OWNER_UID, 'habits', imageHabit.id)), imageHabit));

    // 4. Hábito a evitar (kind = 'avoid')
    const avoidHabit: Habit = {
      id: 'habit-avoid',
      title: 'Redes sociais à noite',
      category: 'Mente',
      icon: 'zap',
      kind: 'avoid',
      period: 'evening',
      frequency: [0, 1, 2, 3, 4, 5, 6],
      archived: false,
      createdAt: 1760000002000
    };
    const avoidRef = doc(db, subDocPath(OWNER_UID, 'habits', avoidHabit.id));
    await assertSucceeds(setDoc(avoidRef, avoidHabit));

    // 5. Documento legado (sem period, hideTitle, archived) atualizado com merge e exclusão
    const legacyRef = doc(db, subDocPath(OWNER_UID, 'habits', 'habit-legacy'));
    await assertSucceeds(
      setDoc(legacyRef, {
        id: 'habit-legacy',
        title: 'Hábito antigo',
        category: 'Geral',
        icon: 'target',
        frequency: [1, 3, 5],
        createdAt: 1700000000000
      })
    );
    await assertSucceeds(setDoc(legacyRef, { archived: true, hideTitle: true }, { merge: true }));
    await assertSucceeds(deleteDoc(legacyRef));
  });

  it('permite ao dono criar, ler, atualizar e excluir logs, graces, slips, pomoSessions e tasks reais (e deletar doc raiz do usuário)', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();
    const dateKey = '2026-10-19';

    // Logs (com lista preenchida, lista vazia ao desmarcar e legado sem updatedAt atualizado com merge)
    const logRef = doc(db, subDocPath(OWNER_UID, 'logs', dateKey));
    await assertSucceeds(
      setDoc(logRef, {
        date: dateKey,
        completedHabitIds: ['habit-1', 'habit-2'],
        updatedAt: Date.now()
      })
    );
    await assertSucceeds(setDoc(logRef, { date: dateKey, completedHabitIds: [], updatedAt: Date.now() }));
    await assertSucceeds(getDoc(logRef));

    const legacyLogRef = doc(db, subDocPath(OWNER_UID, 'logs', '2026-10-10'));
    await assertSucceeds(setDoc(legacyLogRef, { date: '2026-10-10', completedHabitIds: ['habit-1'] }));
    await assertSucceeds(setDoc(legacyLogRef, { updatedAt: Date.now() }, { merge: true }));

    // Graces
    const graceRef = doc(db, subDocPath(OWNER_UID, 'graces', dateKey));
    await assertSucceeds(
      setDoc(graceRef, {
        date: dateKey,
        habitIds: ['habit-1'],
        updatedAt: Date.now()
      })
    );
    await assertSucceeds(getDoc(graceRef));
    await assertSucceeds(deleteDoc(graceRef));

    // Slips
    const slipRef = doc(db, subDocPath(OWNER_UID, 'slips', dateKey));
    await assertSucceeds(
      setDoc(slipRef, {
        date: dateKey,
        habitIds: ['habit-avoid'],
        updatedAt: Date.now()
      })
    );
    await assertSucceeds(getDoc(slipRef));
    await assertSucceeds(deleteDoc(slipRef));

    // PomoSessions (com e sem habitId, e com taskId)
    const focusSession: PomoSession = {
      id: 'pomo-1760000000000',
      kind: 'focus',
      startedAt: 1760000000000,
      endedAt: 1760001500000,
      plannedSeconds: 1500,
      actualSeconds: 1500,
      completed: true,
      habitId: 'habit-1',
      taskId: 'task-1760000000000'
    };
    const breakSession: PomoSession = {
      id: 'pomo-1760002000000',
      kind: 'short',
      startedAt: 1760002000000,
      endedAt: 1760002180000,
      plannedSeconds: 300,
      actualSeconds: 180,
      completed: false
    };
    const focusRef = doc(db, subDocPath(OWNER_UID, 'pomoSessions', focusSession.id));
    const breakRef = doc(db, subDocPath(OWNER_UID, 'pomoSessions', breakSession.id));
    await assertSucceeds(setDoc(focusRef, focusSession));
    await assertSucceeds(setDoc(breakRef, breakSession));
    await assertSucceeds(getDoc(focusRef));
    await assertSucceeds(deleteDoc(breakRef));

    // Tasks (tarefa básica e tarefa completa com google e tombstones)
    const taskBasic: PomoTask = {
      id: 'task-1760000000000',
      title: 'Escrever especificações da feature',
      estimatedPomos: 2,
      done: false,
      createdAt: 1760000000000,
      updatedAt: 1760000000000,
      order: 0
    };
    const taskRich: PomoTask = {
      id: 'task-rich-1',
      title: 'Revisar pull request',
      notes: 'Checar cobertura de testes unitários e regras do Firestore',
      estimatedPomos: 4,
      done: true,
      doneAt: 1760003600000,
      createdAt: 1760000000000,
      updatedAt: 1760003600000,
      order: 1,
      deleted: true,
      google: {
        listId: 'list-dev-tasks',
        taskId: 'gtask-987',
        updated: '2026-11-02T20:30:00.000Z'
      }
    };
    const taskBasicRef = doc(db, subDocPath(OWNER_UID, 'tasks', taskBasic.id));
    const taskRichRef = doc(db, subDocPath(OWNER_UID, 'tasks', taskRich.id));
    await assertSucceeds(setDoc(taskBasicRef, taskBasic));
    await assertSucceeds(setDoc(taskRichRef, taskRich));
    await assertSucceeds(getDoc(taskBasicRef));
    await assertSucceeds(updateDoc(taskBasicRef, { estimatedPomos: 3, updatedAt: Date.now() }));
    await assertSucceeds(deleteDoc(taskRichRef));

    // Deleção do documento raiz do usuário (usada no batch de deleteAllCloudData)
    await assertSucceeds(deleteDoc(doc(db, userDocPath(OWNER_UID))));
  });

  it('nega leitura, criação, atualização e exclusão por outro uid autenticado ou cliente não autenticado', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, subDocPath(OWNER_UID, 'habits', 'habit-1')), DEFAULT_HABITS[0]);
      await setDoc(doc(adminDb, subDocPath(OWNER_UID, 'logs', '2026-10-19')), {
        date: '2026-10-19',
        completedHabitIds: ['habit-1'],
        updatedAt: 1000
      });
      await setDoc(doc(adminDb, subDocPath(OWNER_UID, 'graces', '2026-10-19')), {
        date: '2026-10-19',
        habitIds: ['habit-1'],
        updatedAt: 1000
      });
      await setDoc(doc(adminDb, subDocPath(OWNER_UID, 'slips', '2026-10-19')), {
        date: '2026-10-19',
        habitIds: ['habit-1'],
        updatedAt: 1000
      });
      await setDoc(doc(adminDb, subDocPath(OWNER_UID, 'pomoSessions', 'pomo-1')), {
        id: 'pomo-1',
        kind: 'focus',
        startedAt: 1000,
        endedAt: 2000,
        plannedSeconds: 1500,
        actualSeconds: 1500,
        completed: true
      });
      await setDoc(doc(adminDb, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'Tarefa original',
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      });
    });

    const otherDb = testEnv.authenticatedContext(OTHER_UID).firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    for (const clientDb of [otherDb, unauthDb]) {
      await assertFails(getDoc(doc(clientDb, subDocPath(OWNER_UID, 'habits', 'habit-1'))));
      await assertFails(setDoc(doc(clientDb, subDocPath(OWNER_UID, 'habits', 'habit-2')), DEFAULT_HABITS[1]));
      await assertFails(updateDoc(doc(clientDb, subDocPath(OWNER_UID, 'habits', 'habit-1')), { title: 'Invasão' }));
      await assertFails(deleteDoc(doc(clientDb, subDocPath(OWNER_UID, 'habits', 'habit-1'))));

      await assertFails(getDoc(doc(clientDb, subDocPath(OWNER_UID, 'logs', '2026-10-19'))));
      await assertFails(getDoc(doc(clientDb, subDocPath(OWNER_UID, 'graces', '2026-10-19'))));
      await assertFails(getDoc(doc(clientDb, subDocPath(OWNER_UID, 'slips', '2026-10-19'))));
      await assertFails(getDoc(doc(clientDb, subDocPath(OWNER_UID, 'pomoSessions', 'pomo-1'))));
      await assertFails(getDoc(doc(clientDb, subDocPath(OWNER_UID, 'tasks', 'task-1'))));
      await assertFails(
        setDoc(doc(clientDb, subDocPath(OWNER_UID, 'tasks', 'task-hack')), {
          id: 'task-hack',
          title: 'Hacked',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 0
        })
      );
      await assertFails(updateDoc(doc(clientDb, subDocPath(OWNER_UID, 'tasks', 'task-1')), { title: 'Invasão' }));
      await assertFails(deleteDoc(doc(clientDb, subDocPath(OWNER_UID, 'tasks', 'task-1'))));
      await assertFails(deleteDoc(doc(clientDb, userDocPath(OWNER_UID))));
    }
  });

  it('nega campos extras (hasOnly) em qualquer subcoleção ou mapa aninhado', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();

    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        extraField: 'nao-permitido'
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        cover: { type: 'pattern', pattern: 'dots', tone: 'mid', extra: 1 }
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'logs', '2026-10-19')), {
        date: '2026-10-19',
        completedHabitIds: ['habit-1'],
        updatedAt: 1000,
        hacked: true
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'graces', '2026-10-19')), {
        date: '2026-10-19',
        habitIds: ['habit-1'],
        extra: 'x'
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'slips', '2026-10-19')), {
        date: '2026-10-19',
        habitIds: ['habit-1'],
        extra: 'x'
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'pomoSessions', 'pomo-1')), {
        id: 'pomo-1',
        kind: 'focus',
        startedAt: 1000,
        endedAt: 2000,
        plannedSeconds: 1500,
        actualSeconds: 1500,
        completed: true,
        bonus: 999
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'Tarefa',
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0,
        campoInesperado: true
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'Tarefa',
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0,
        google: {
          listId: 'l1',
          taskId: 't1',
          updated: '2026-11-02T20:00:00Z',
          extra: 'hacked'
        }
      })
    );
  });

  it('nega tipos errados e valores fora do domínio esperado', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();

    // frequency como string em vez de lista
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        frequency: 'invalido'
      })
    );
    // id divergente do habitId do caminho
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-outro-id')), DEFAULT_HABITS[0])
    );
    // period inválido
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        period: 'dawn'
      })
    );
    // completedHabitIds não-lista
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'logs', '2026-10-19')), {
        date: '2026-10-19',
        completedHabitIds: 'habit-1'
      })
    );
    // dateKey malformada
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'logs', '2026-10-9')), {
        date: '2026-10-9',
        completedHabitIds: []
      })
    );
    // pomoSession com endedAt < startedAt
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'pomoSessions', 'pomo-1')), {
        id: 'pomo-1',
        kind: 'focus',
        startedAt: 5000,
        endedAt: 1000,
        plannedSeconds: 1500,
        actualSeconds: 1500,
        completed: true
      })
    );
    // pomoSession com taskId inválido (vazio)
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'pomoSessions', 'pomo-1')), {
        id: 'pomo-1',
        kind: 'focus',
        startedAt: 1000,
        endedAt: 2000,
        plannedSeconds: 1500,
        actualSeconds: 1500,
        completed: true,
        taskId: ''
      })
    );
    // task com id divergente
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-outro',
        title: 'Título',
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      })
    );
    // task com estimatedPomos fora de 1..12
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'Título',
        estimatedPomos: 0,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'Título',
        estimatedPomos: 13,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      })
    );
    // task com done não-booleano
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'Título',
        estimatedPomos: 2,
        done: 'sim',
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      })
    );
  });

  it('nega strings e listas acima dos limites de tamanho', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();

    // title > 120 chars
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        title: 'a'.repeat(121)
      })
    );
    // description > 140 chars
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        description: 'd'.repeat(141)
      })
    );
    // cover.dataUrl > 130000 chars
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        cover: {
          type: 'image',
          dataUrl: `data:image/jpeg;base64,${'A'.repeat(130000)}`
        }
      })
    );
    // frequency > 7 itens
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        frequency: [0, 1, 2, 3, 4, 5, 6, 7]
      })
    );
    // completedHabitIds > 200 itens
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'logs', '2026-10-19')), {
        date: '2026-10-19',
        completedHabitIds: Array.from({ length: 201 }, (_, i) => `h-${i}`)
      })
    );
    // graces e slips habitIds > 200 itens
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'graces', '2026-10-19')), {
        date: '2026-10-19',
        habitIds: Array.from({ length: 201 }, (_, i) => `h-${i}`)
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'slips', '2026-10-19')), {
        date: '2026-10-19',
        habitIds: Array.from({ length: 201 }, (_, i) => `h-${i}`)
      })
    );
    // weeklyTargets > 20 itens
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1')), {
        ...DEFAULT_HABITS[0],
        weeklyTargets: Array.from({ length: 21 }, (_, i) => ({
          from: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
          target: 3
        }))
      })
    );
    // task.title > 200 chars
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'a'.repeat(201),
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      })
    );
    // task.notes > 1000 chars
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-1')), {
        id: 'task-1',
        title: 'Título',
        notes: 'n'.repeat(1001),
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      })
    );
    // pomoSessions.taskId > 100 chars
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'pomoSessions', 'pomo-1')), {
        id: 'pomo-1',
        kind: 'focus',
        startedAt: 1000,
        endedAt: 2000,
        plannedSeconds: 1500,
        actualSeconds: 1500,
        completed: true,
        taskId: 't'.repeat(101)
      })
    );
  });

  it('cobre casos (a)-(e): cover ~120k chars, remoção do último check-in/perdão/recaída, setDoc merge + updateDoc, weeklyTargets e documentos legados', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();

    // (a) Hábito com cover image de ~120 mil caracteres de dataUrl válido (limite COVER_MAX_BYTES = 90 KB -> ~122.880 chars base64)
    const largeBase64Payload = 'QUJD'.repeat(30000); // 120.000 chars base64 múltiplos de 4
    const largeDataUrl = `data:image/jpeg;base64,${largeBase64Payload}`;
    const largeCover = sanitizeHabitCover({
      type: 'image',
      dataUrl: largeDataUrl,
      x: 0.5,
      y: 0.5,
      zoom: 1.2
    });
    const largeCoverHabit: Habit = {
      ...DEFAULT_HABITS[0],
      id: 'habit-cover-120k',
      cover: largeCover
    };
    await assertSucceeds(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', largeCoverHabit.id)), largeCoverHabit)
    );

    // (b) Fluxo REAL de remover o último check-in, último perdão e última recaída de um dia:
    // - toggleHabitCompletion grava completedHabitIds: [] com setDoc quando o último check-in é desmarcado
    // - persistGraces e persistSlips chamam deleteDoc quando rest.length === 0 (e a regra também aceita habitIds: [] por segurança)
    const dayKey = '2026-10-18';
    const logRef = doc(db, subDocPath(OWNER_UID, 'logs', dayKey));
    await assertSucceeds(setDoc(logRef, { date: dayKey, completedHabitIds: ['1'], updatedAt: 1000 }));
    await assertSucceeds(setDoc(logRef, { date: dayKey, completedHabitIds: [], updatedAt: 2000 }));

    const graceRef = doc(db, subDocPath(OWNER_UID, 'graces', dayKey));
    await assertSucceeds(setDoc(graceRef, { date: dayKey, habitIds: ['1'], updatedAt: 1000 }));
    await assertSucceeds(deleteDoc(graceRef));
    await assertSucceeds(setDoc(graceRef, { date: dayKey, habitIds: [], updatedAt: 2000 }));

    const slipRef = doc(db, subDocPath(OWNER_UID, 'slips', dayKey));
    await assertSucceeds(setDoc(slipRef, { date: dayKey, habitIds: ['1'], updatedAt: 1000 }));
    await assertSucceeds(deleteDoc(slipRef));
    await assertSucceeds(setDoc(slipRef, { date: dayKey, habitIds: [], updatedAt: 2000 }));

    // (c) Updates com setDoc(..., { merge: true }), updateDoc(...) e setDoc completo (como toggleHideTitle/toggleArchiveHabit/saveHabit fazem)
    const updateRef = doc(db, subDocPath(OWNER_UID, 'habits', 'habit-update-flow'));
    await assertSucceeds(setDoc(updateRef, { ...DEFAULT_HABITS[0], id: 'habit-update-flow' }));
    await assertSucceeds(updateDoc(updateRef, { title: 'Título atualizado via updateDoc', hideTitle: true }));
    await assertSucceeds(setDoc(updateRef, { archived: true, featured: true }, { merge: true }));
    await assertFails(updateDoc(updateRef, { campoInvalido: 123 }));
    await assertFails(setDoc(updateRef, { period: 'invalid-period' }, { merge: true }));
    await assertFails(updateDoc(updateRef, { createdAt: 999 }));
    await assertFails(setDoc(updateRef, { createdAt: 999 }, { merge: true }));

    // (d) weeklyTargets: transição de meta semanal -> mudança de meta -> volta para dias fixos (sem weeklyTargets) e lista vazia
    const w1 = applyWeeklyTargetChange(undefined, 3, new Date('2026-10-01T12:00:00Z'));
    const habitWeekly1: Habit = {
      ...DEFAULT_HABITS[0],
      id: 'habit-weekly',
      ...w1
    };
    const weeklyRef = doc(db, subDocPath(OWNER_UID, 'habits', 'habit-weekly'));
    await assertSucceeds(setDoc(weeklyRef, habitWeekly1));

    const w2 = applyWeeklyTargetChange(habitWeekly1, 5, new Date('2026-10-15T12:00:00Z'));
    await assertSucceeds(setDoc(weeklyRef, { ...habitWeekly1, ...w2 }));

    // Volta para modo de dias fixos (applyWeeklyTargetChange(habit, undefined) retorna {}, saveHabit sobrescreve sem weeklyTarget*)
    const wFixed = applyWeeklyTargetChange({ ...habitWeekly1, ...w2 }, undefined, new Date('2026-10-19T12:00:00Z'));
    const { weeklyTarget: _wt, weeklyTargetFrom: _wtf, weeklyTargets: _wts, ...baseHabit } = habitWeekly1;
    await assertSucceeds(setDoc(weeklyRef, { ...baseHabit, ...wFixed }));
    // Também aceita weeklyTargets: [] caso algum documento legado tenha array vazio
    await assertSucceeds(setDoc(weeklyRef, { ...baseHabit, weeklyTargets: [] }));

    // (e) Documentos antigos com formato legado (commit inicial sem period/hideTitle/archived; hábito semanal pré-histórico só com weeklyTarget sem weeklyTargets)
    const legacyV1Ref = doc(db, subDocPath(OWNER_UID, 'habits', 'habit-legacy-v1'));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, subDocPath(OWNER_UID, 'habits', 'habit-legacy-v1')), {
        id: 'habit-legacy-v1',
        title: 'Hábito v1',
        category: 'Saúde',
        icon: 'heart',
        frequency: [1, 2, 3],
        weeklyTarget: 3,
        createdAt: 1700000000000
      });
    });
    // Próxima atualização pelo app (ex.: toggleHideTitle / toggleArchiveHabit) sucede sem rejeição
    await assertSucceeds(updateDoc(legacyV1Ref, { hideTitle: true }));
    await assertSucceeds(updateDoc(legacyV1Ref, { archived: true }));
  });

  it('impede alteração do campo createdAt na atualização de hábitos e tarefas (FSR-02)', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();
    const habitRef = doc(db, subDocPath(OWNER_UID, 'habits', 'habit-created-at-check'));
    const initialHabit: Habit = {
      ...DEFAULT_HABITS[0],
      id: 'habit-created-at-check',
      createdAt: 1760000000000
    };

    // Criação com createdAt válido sucede
    await assertSucceeds(setDoc(habitRef, initialHabit));

    // Atualização mantendo o createdAt original sucede (via updateDoc e setDoc com merge ou objeto completo)
    await assertSucceeds(updateDoc(habitRef, { title: 'Título atualizado' }));
    await assertSucceeds(setDoc(habitRef, { ...initialHabit, title: 'Outro título' }));
    await assertSucceeds(setDoc(habitRef, { title: 'Merge com mesmo createdAt', createdAt: initialHabit.createdAt }, { merge: true }));

    // Tentativa de alterar createdAt é estritamente rejeitada
    await assertFails(updateDoc(habitRef, { createdAt: 1760000999999 }));
    await assertFails(setDoc(habitRef, { ...initialHabit, createdAt: 1760000999999 }));
    await assertFails(setDoc(habitRef, { createdAt: 1760000999999 }, { merge: true }));

    // Tarefas também devem preservar createdAt
    const taskRef = doc(db, subDocPath(OWNER_UID, 'tasks', 'task-created-at-check'));
    const initialTask: PomoTask = {
      id: 'task-created-at-check',
      title: 'Tarefa imutabilidade',
      estimatedPomos: 2,
      done: false,
      createdAt: 1760000000000,
      updatedAt: 1760000000000,
      order: 0
    };
    await assertSucceeds(setDoc(taskRef, initialTask));
    await assertSucceeds(updateDoc(taskRef, { title: 'Título atualizado' }));
    await assertFails(updateDoc(taskRef, { createdAt: 1760000999999 }));
    await assertFails(setDoc(taskRef, { ...initialTask, createdAt: 1760000999999 }));
  });

  it('nega coleções desconhecidas, escrita direta no doc do usuário e appId diferente de mono-habit-tracker', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();

    // Coleção desconhecida dentro do usuário
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'arbitraryCollection', 'doc-1')), {
        qualquer: 'coisa'
      })
    );
    // Escrita direta no documento raiz do usuário
    await assertFails(
      setDoc(doc(db, userDocPath(OWNER_UID)), {
        role: 'admin'
      })
    );
    // Outro appId
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-1', 'outro-app-id')), DEFAULT_HABITS[0])
    );
    // Caminho fora de /artifacts/mono-habit-tracker
    await assertFails(setDoc(doc(db, `users/${OWNER_UID}`), { name: 'Teste' }));
  });

  it('permite ao dono criar, ler, atualizar e excluir prefs/googleTasks com validação estrita, e nega prefId inválido, campos inválidos ou invasões', async () => {
    const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
    const otherDb = testEnv.authenticatedContext(OTHER_UID).firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    const validPrefRef = doc(ownerDb, subDocPath(OWNER_UID, 'prefs', 'googleTasks'));
    const validData = {
      listId: 'google-tasks-list-123',
      listTitle: 'Tarefas de Trabalho',
      updatedAt: 1760000000000
    };

    // 1. Sucesso para o dono: criar, ler, atualizar e excluir
    await assertSucceeds(setDoc(validPrefRef, validData));
    await assertSucceeds(getDoc(validPrefRef));
    await assertSucceeds(
      updateDoc(validPrefRef, {
        listTitle: 'Tarefas de Trabalho Renomeadas',
        updatedAt: 1760000001000
      })
    );
    await assertSucceeds(deleteDoc(validPrefRef));

    // 2. Nega prefId diferente de 'googleTasks'
    const invalidPrefRef = doc(ownerDb, subDocPath(OWNER_UID, 'prefs', 'otherPref'));
    await assertFails(setDoc(invalidPrefRef, validData));

    // 3. Nega campos extras (hasOnly)
    await assertFails(
      setDoc(validPrefRef, {
        ...validData,
        extraField: 'proibido'
      })
    );

    // 4. Nega campos ausentes (hasAll)
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'l1',
        listTitle: 't1'
      })
    );
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'l1',
        updatedAt: 123
      })
    );

    // 5. Nega tipos incorretos
    await assertFails(
      setDoc(validPrefRef, {
        listId: 12345,
        listTitle: 'Título',
        updatedAt: 1000
      })
    );
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'l1',
        listTitle: true,
        updatedAt: 1000
      })
    );
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'l1',
        listTitle: 'Título',
        updatedAt: '1000'
      })
    );

    // 6. Nega limites de tamanho (strings vazias ou > 100 caracteres) e updatedAt negativo
    await assertFails(
      setDoc(validPrefRef, {
        listId: '',
        listTitle: 'Título',
        updatedAt: 1000
      })
    );
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'l1',
        listTitle: '',
        updatedAt: 1000
      })
    );
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'a'.repeat(101),
        listTitle: 'Título',
        updatedAt: 1000
      })
    );
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'l1',
        listTitle: 'b'.repeat(101),
        updatedAt: 1000
      })
    );
    await assertFails(
      setDoc(validPrefRef, {
        listId: 'l1',
        listTitle: 'Título',
        updatedAt: -1
      })
    );

    // 7. Nega acesso para outro usuário ou não autenticado
    await assertSucceeds(setDoc(validPrefRef, validData));
    const otherPrefRef = doc(otherDb, subDocPath(OWNER_UID, 'prefs', 'googleTasks'));
    const unauthPrefRef = doc(unauthDb, subDocPath(OWNER_UID, 'prefs', 'googleTasks'));

    await assertFails(getDoc(otherPrefRef));
    await assertFails(getDoc(unauthPrefRef));
    await assertFails(setDoc(otherPrefRef, validData));
    await assertFails(setDoc(unauthPrefRef, validData));
    await assertFails(updateDoc(otherPrefRef, { listTitle: 'Hacked' }));
    await assertFails(deleteDoc(otherPrefRef));
    await assertFails(deleteDoc(unauthPrefRef));
  });

  it('valida dueDate e dueTime opcionais nas tarefas (aceita válidos e rejeita formatos inválidos ou dueTime sem dueDate)', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();
    const baseTask = {
      id: 'task-due-valid',
      title: 'Estudar Tera',
      estimatedPomos: 2,
      done: false,
      createdAt: 1760000000000,
      updatedAt: 1760000000000,
      order: 0
    };

    // Válidos: só dueDate, e dueDate + dueTime
    await assertSucceeds(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-due-date-only')), {
        ...baseTask,
        id: 'task-due-date-only',
        dueDate: '2026-12-15'
      })
    );
    await assertSucceeds(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-due-valid')), {
        ...baseTask,
        dueDate: '2026-12-15',
        dueTime: '19:00'
      })
    );

    // Inválidos: dueDate malformado
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-bad-date')), {
        ...baseTask,
        id: 'task-bad-date',
        dueDate: '15/12/2026'
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-bad-date-2')), {
        ...baseTask,
        id: 'task-bad-date-2',
        dueDate: '2026-12-5'
      })
    );

    // Inválidos: dueTime malformado
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-bad-time')), {
        ...baseTask,
        id: 'task-bad-time',
        dueDate: '2026-12-15',
        dueTime: '25:00'
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-bad-time-2')), {
        ...baseTask,
        id: 'task-bad-time-2',
        dueDate: '2026-12-15',
        dueTime: '9:00'
      })
    );

    // Inválido: dueTime sem dueDate
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'tasks', 'task-time-no-date')), {
        ...baseTask,
        id: 'task-time-no-date',
        dueTime: '19:00'
      })
    );
  });

  it('valida amountGoal em habits e CRUD/segurança da subcoleção progress', async () => {
    const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
    const otherDb = testEnv.authenticatedContext(OTHER_UID).firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    // 1. Hábitos com amountGoal válido (count com unit/step e minutes)
    const countHabit: Habit = {
      ...DEFAULT_HABITS[0],
      id: 'habit-amount-count',
      amountGoal: { type: 'count', target: 8, unit: 'copos', step: 1 }
    };
    const minutesHabit: Habit = {
      ...DEFAULT_HABITS[0],
      id: 'habit-amount-minutes',
      amountGoal: { type: 'minutes', target: 30 }
    };
    await assertSucceeds(setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', countHabit.id)), countHabit));
    await assertSucceeds(setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', minutesHabit.id)), minutesHabit));

    // 2. amountGoal inválido (tipo, target fora do limite, unit > 12, step fora do limite, campo extra)
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', 'habit-bad-type')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-bad-type',
        amountGoal: { type: 'hours', target: 2 }
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', 'habit-bad-target-low')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-bad-target-low',
        amountGoal: { type: 'count', target: 0 }
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', 'habit-bad-target-high')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-bad-target-high',
        amountGoal: { type: 'count', target: 1001 }
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', 'habit-bad-unit')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-bad-unit',
        amountGoal: { type: 'count', target: 8, unit: 'u'.repeat(13) }
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', 'habit-bad-step')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-bad-step',
        amountGoal: { type: 'minutes', target: 30, step: 101 }
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'habits', 'habit-bad-extra')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-bad-extra',
        amountGoal: { type: 'count', target: 8, extra: true }
      })
    );

    // 3. Documento progress válido (create, read, update, delete)
    const dateKey = '2026-10-19';
    const progressRef = doc(ownerDb, subDocPath(OWNER_UID, 'progress', dateKey));
    await assertSucceeds(
      setDoc(progressRef, {
        date: dateKey,
        values: { 'habit-amount-count': 3, 'habit-amount-minutes': 20 },
        updatedAt: Date.now()
      })
    );
    await assertSucceeds(getDoc(progressRef));
    await assertSucceeds(
      setDoc(progressRef, {
        date: dateKey,
        values: { 'habit-amount-count': 8 },
        updatedAt: Date.now()
      })
    );

    // 4. Nega acesso a progress por outro usuário ou sem autenticação
    const otherProgressRef = doc(otherDb, subDocPath(OWNER_UID, 'progress', dateKey));
    const unauthProgressRef = doc(unauthDb, subDocPath(OWNER_UID, 'progress', dateKey));
    await assertFails(getDoc(otherProgressRef));
    await assertFails(getDoc(unauthProgressRef));
    await assertFails(setDoc(otherProgressRef, { date: dateKey, values: { a: 1 }, updatedAt: 1000 }));
    await assertFails(deleteDoc(otherProgressRef));
    await assertFails(deleteDoc(unauthProgressRef));

    await assertSucceeds(deleteDoc(progressRef));

    // 5. Nega progress com campo extra, date divergente, values inválido ou > 200 itens
    await assertFails(
      setDoc(progressRef, {
        date: dateKey,
        values: { 'habit-amount-count': 3 },
        updatedAt: Date.now(),
        extraField: 'proibido'
      })
    );
    await assertFails(
      setDoc(progressRef, {
        date: '2026-10-20',
        values: { 'habit-amount-count': 3 }
      })
    );
    await assertFails(
      setDoc(progressRef, {
        date: dateKey,
        values: ['habit-amount-count']
      })
    );
    const tooMany: Record<string, number> = {};
    for (let i = 0; i < 201; i++) tooMany[`h-${i}`] = 1;
    await assertFails(
      setDoc(progressRef, {
        date: dateKey,
        values: tooMany
      })
    );
  });

  it('valida reminderTime em hábitos (aceita HH:MM válido; recusa horário inválido e tipo numérico)', async () => {
    const db = testEnv.authenticatedContext(OWNER_UID).firestore();
    const ref = doc(db, subDocPath(OWNER_UID, 'habits', 'habit-reminder-1'));

    await assertSucceeds(
      setDoc(ref, {
        ...DEFAULT_HABITS[0],
        id: 'habit-reminder-1',
        reminderTime: '18:00'
      })
    );
    await assertSucceeds(updateDoc(ref, { reminderTime: '00:00' }));
    await assertSucceeds(updateDoc(ref, { reminderTime: '23:59' }));

    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-reminder-bad-hour')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-reminder-bad-hour',
        reminderTime: '25:00'
      })
    );
    await assertFails(
      setDoc(doc(db, subDocPath(OWNER_UID, 'habits', 'habit-reminder-num')), {
        ...DEFAULT_HABITS[0],
        id: 'habit-reminder-num',
        reminderTime: 1800
      })
    );
  });

  it('valida prefs/calendar (aceita até 20 calendarIds + updatedAt; recusa >20, campo extra, tipo errado e acesso de terceiros)', async () => {
    const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
    const otherDb = testEnv.authenticatedContext(OTHER_UID).firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    const calRef = doc(ownerDb, subDocPath(OWNER_UID, 'prefs', 'calendar'));
    const validData = {
      calendarIds: ['primary', 'work@group.calendar.google.com'],
      updatedAt: 1760000000000
    };

    // 1. Dono cria, lê, atualiza (inclusive lista vazia ou com 20 agendas) e exclui
    await assertSucceeds(setDoc(calRef, validData));
    await assertSucceeds(getDoc(calRef));
    await assertSucceeds(
      updateDoc(calRef, {
        calendarIds: Array.from({ length: 20 }, (_, i) => `cal-${i}`),
        updatedAt: 1760000001000
      })
    );
    await assertSucceeds(setDoc(calRef, { calendarIds: [], updatedAt: 1760000002000 }));

    // 2. Terceiros e não autenticados não podem ler, escrever nem apagar
    const otherRef = doc(otherDb, subDocPath(OWNER_UID, 'prefs', 'calendar'));
    const unauthRef = doc(unauthDb, subDocPath(OWNER_UID, 'prefs', 'calendar'));
    await assertFails(getDoc(otherRef));
    await assertFails(getDoc(unauthRef));
    await assertFails(setDoc(otherRef, validData));
    await assertFails(deleteDoc(otherRef));
    await assertFails(deleteDoc(unauthRef));

    await assertSucceeds(deleteDoc(calRef));

    // 3. Mais de 20 agendas -> falha
    await assertFails(
      setDoc(calRef, {
        calendarIds: Array.from({ length: 21 }, (_, i) => `cal-${i}`),
        updatedAt: 1760000003000
      })
    );

    // 4. Campo extra (hasOnly) -> falha
    await assertFails(
      setDoc(calRef, {
        ...validData,
        accessToken: 'nunca-permitido'
      })
    );

    // 5. Campo obrigatório ausente (hasAll) ou tipo inválido -> falha
    await assertFails(setDoc(calRef, { calendarIds: ['primary'] }));
    await assertFails(setDoc(calRef, { updatedAt: 1000 }));
    await assertFails(setDoc(calRef, { calendarIds: 'primary', updatedAt: 1000 }));
    await assertFails(setDoc(calRef, { calendarIds: ['primary'], updatedAt: -1 }));
  });

  it('valida CRUD, limites e isolamento da subcoleção goals/{goalId}', async () => {
    const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
    const otherDb = testEnv.authenticatedContext(OTHER_UID).firestore();
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    const goalRef = doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-1'));
    const validGoal = {
      id: 'goal-1',
      title: '12 livros no ano',
      note: 'Um por mês',
      habitId: 'habit-1',
      kind: 'manual',
      target: 12,
      unit: 'livros',
      current: 2,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      createdAt: 1000,
      updatedAt: 2000
    };

    // Create, read, update válidos
    await assertSucceeds(setDoc(goalRef, validGoal));
    await assertSucceeds(getDoc(goalRef));
    await assertSucceeds(
      setDoc(goalRef, { ...validGoal, current: 3, updatedAt: 3000 })
    );

    // Update alterando createdAt -> falha
    await assertFails(
      setDoc(goalRef, { ...validGoal, createdAt: 999, updatedAt: 4000 })
    );

    // Meta automática e intenção válidas
    await assertSucceeds(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-auto')), {
        id: 'goal-auto',
        title: '150 min por semana',
        habitId: 'habit-ex',
        kind: 'habit-amount',
        target: 150,
        cadence: 'week',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        createdAt: 1000,
        updatedAt: 1000
      })
    );
    await assertSucceeds(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-int')), {
        id: 'goal-int',
        title: 'Preferir alimentos in natura',
        kind: 'intention',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        createdAt: 1000,
        updatedAt: 1000
      })
    );

    // Outro usuário e não autenticado -> falha
    const otherRef = doc(otherDb, subDocPath(OWNER_UID, 'goals', 'goal-1'));
    const unauthRef = doc(unauthDb, subDocPath(OWNER_UID, 'goals', 'goal-1'));
    await assertFails(getDoc(otherRef));
    await assertFails(getDoc(unauthRef));
    await assertFails(setDoc(otherRef, validGoal));
    await assertFails(deleteDoc(otherRef));
    await assertFails(deleteDoc(unauthRef));

    // Delete pelo dono -> ok
    await assertSucceeds(deleteDoc(goalRef));

    // Campos inválidos / limites / hasOnly
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-extra')), {
        ...validGoal,
        id: 'goal-extra',
        extra: true
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-dates')), {
        ...validGoal,
        id: 'goal-dates',
        startDate: '2026-12-31',
        endDate: '2026-01-01'
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-kind')), {
        ...validGoal,
        id: 'goal-kind',
        kind: 'invalido'
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-target')), {
        ...validGoal,
        id: 'goal-target',
        target: 100001
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, subDocPath(OWNER_UID, 'goals', 'goal-unit')), {
        ...validGoal,
        id: 'goal-unit',
        unit: 'u'.repeat(13)
      })
    );
  });
});
