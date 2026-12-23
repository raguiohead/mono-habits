import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  initializeAuth
} from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calculateStreak, getHabitsForDate } from '@/lib/analytics';
import { getEffectiveCompletedIds } from '@/lib/avoid';
import { computeGoalProgress, normalizeGoal } from '@/lib/goals';
import { monolithState } from '@/lib/monolith';
import { normalizeTask } from '@/lib/tasks';
import { APP_ID } from '../src/config.js';
import { createMonoHabitsServer } from '../src/server.js';
import { FirestoreStore } from '../src/store.js';

const PROJECT_ID = 'demo-mono-habits';
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8088';

function parseJson(res: unknown): Record<string, unknown> {
  const content = (res as { content: Array<{ type: string; text: string }> }).content;
  return JSON.parse(content[0].text) as Record<string, unknown>;
}

describe('Integração MCP com Emuladores Firebase (Auth + Firestore + firestore.rules reais)', () => {
  const appA = initializeApp(
    { apiKey: 'demo-api-key', authDomain: `${PROJECT_ID}.firebaseapp.com`, projectId: PROJECT_ID },
    'mcp-emulator-a'
  );
  const appB = initializeApp(
    { apiKey: 'demo-api-key', authDomain: `${PROJECT_ID}.firebaseapp.com`, projectId: PROJECT_ID },
    'mcp-emulator-b'
  );

  const authA = initializeAuth(appA, { persistence: inMemoryPersistence });
  const authB = initializeAuth(appB, { persistence: inMemoryPersistence });
  const dbA = getFirestore(appA);
  const dbB = getFirestore(appB);

  let uidA = '';
  let storeA: FirestoreStore;
  let clientA: Client;
  let closeClientA: () => Promise<void>;
  const fixedNow = new Date(2026, 11, 20, 10, 0, 0);

  beforeAll(async () => {
    connectAuthEmulator(authA, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true });
    connectAuthEmulator(authB, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true });
    const [fsHost, fsPort] = FIRESTORE_EMULATOR_HOST.split(':');
    connectFirestoreEmulator(dbA, fsHost, Number(fsPort));
    connectFirestoreEmulator(dbB, fsHost, Number(fsPort));

    const credA = await createUserWithEmailAndPassword(authA, 'alice@demo.local', 'password123');
    await createUserWithEmailAndPassword(authB, 'bob@demo.local', 'password123');
    uidA = credA.user.uid;

    storeA = new FirestoreStore(async () => ({ db: dbA, uid: uidA }));
    const serverA = createMonoHabitsServer({ store: storeA, clock: () => fixedNow });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    clientA = new Client({ name: 'emulator-client-a', version: '1.0.0' });
    await Promise.all([serverA.connect(serverTransport), clientA.connect(clientTransport)]);
    closeClientA = async () => {
      await clientA.close();
      await serverA.close();
    };
  });

  afterAll(async () => {
    await closeClientA?.();
    await Promise.all([deleteApp(appA), deleteApp(appB)]);
  });

  it('grava hábitos, progresso, escorregão e tarefas aceitos pelas regras reais e lidos pelo app', async () => {
    // 1. Criar hábito simples e fazer check-in
    const hSimple = parseJson(
      await clientA.callTool({
        name: 'create_habit',
        arguments: { title: 'Caminhar', icon: 'activity', period: 'morning', today: '2026-12-19' }
      })
    );
    const simpleId = (hSimple.habit as { id: string }).id;
    expect(hSimple.created).toBe(true);

    const checkRes = parseJson(
      await clientA.callTool({
        name: 'check_in_habit',
        arguments: { habitId: simpleId, date: '2026-12-20' }
      })
    );
    expect(checkRes.done).toBe(true);

    // 2. Criar hábito de quantidade e cruzar meta via add_habit_progress
    const hAmount = parseJson(
      await clientA.callTool({
        name: 'create_habit',
        arguments: {
          title: 'Água',
          icon: 'droplets',
          amountGoal: { type: 'count', target: 4, unit: 'copos', step: 2 },
          today: '2026-12-20'
        }
      })
    );
    const amountId = (hAmount.habit as { id: string }).id;
    await clientA.callTool({
      name: 'add_habit_progress',
      arguments: { habitId: amountId, date: '2026-12-20' }
    });
    const add2 = parseJson(
      await clientA.callTool({
        name: 'add_habit_progress',
        arguments: { habitId: amountId, date: '2026-12-20' }
      })
    );
    expect(add2.done).toBe(true);

    // 3. Criar hábito a evitar e registrar/desfazer escorregão
    const hAvoid = parseJson(
      await clientA.callTool({
        name: 'create_habit',
        arguments: { title: 'Sem doce', icon: 'zap', kind: 'avoid', today: '2026-12-19' }
      })
    );
    const avoidId = (hAvoid.habit as { id: string }).id;
    await clientA.callTool({
      name: 'log_slip',
      arguments: { habitId: avoidId, date: '2026-12-19', today: '2026-12-20' }
    });

    // 4. Criar, concluir, reabrir, replanejar (com graça em ontem) e excluir (tombstone) tarefa
    const tCreated = parseJson(
      await clientA.callTool({
        name: 'create_task',
        arguments: {
          title: 'Enviar relatório',
          dueDate: '2026-12-19',
          dueTime: '18:00',
          estimatedPomos: 2,
          today: '2026-12-20'
        }
      })
    );
    const taskId = (tCreated.task as { id: string }).id;

    const replan = parseJson(
      await clientA.callTool({
        name: 'replan_tasks',
        arguments: {
          destination: 'today',
          graceHabitIds: [simpleId],
          today: '2026-12-20'
        }
      })
    );
    expect(replan.movedCount).toBe(1);
    expect((replan.appliedGraces as Array<{ habitId: string }>).map((g) => g.habitId)).toContain(simpleId);

    await clientA.callTool({ name: 'complete_task', arguments: { taskId } });
    await clientA.callTool({ name: 'delete_task', arguments: { taskId } });

    // 5. Prova de fidelidade: funções puras do app (src/lib) interpretam exatamente o que o MCP gravou
    const snap = await storeA.loadSnapshot();
    const habitsToday = getHabitsForDate(snap.habits, fixedNow);
    expect(habitsToday.length).toBe(3);

    const effectiveDone = getEffectiveCompletedIds(snap.habits, '2026-12-20', snap.logs, snap.slips, fixedNow);
    expect(effectiveDone).toContain(simpleId);
    expect(effectiveDone).toContain(amountId);
    expect(effectiveDone).toContain(avoidId);

    const simpleHabit = snap.habits.find((h) => h.id === simpleId)!;
    expect(calculateStreak(simpleHabit, snap.logs, fixedNow, snap.graces, snap.slips)).toBe(1);

    const mono = monolithState({
      habits: snap.habits,
      logs: snap.logs,
      slips: snap.slips,
      graces: snap.graces,
      today: fixedNow
    });
    expect(mono.total).toBeGreaterThanOrEqual(3);

    const rawTaskSnap = await getDoc(doc(dbA, 'artifacts', APP_ID, 'users', uidA, 'tasks', taskId));
    expect(rawTaskSnap.exists()).toBe(true);
    const normalized = normalizeTask(rawTaskSnap.data());
    expect(normalized?.deleted).toBe(true);
    expect(normalized?.dueDate).toBe('2026-12-20');
    expect(normalized?.dueTime).toBeUndefined();

    // 6. Isolamento: usuário B não enxerga nem altera dados do usuário A
    await expect(
      getDoc(doc(dbB, 'artifacts', APP_ID, 'users', uidA, 'habits', simpleId))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('grava, atualiza, arquiva e restaura metas aceitas pelas regras reais e isoladas por usuário', async () => {
    const habitRes = parseJson(
      await clientA.callTool({
        name: 'create_habit',
        arguments: { title: 'Ler', icon: 'book', today: '2026-12-19' }
      })
    );
    const habitId = (habitRes.habit as { id: string }).id;
    await clientA.callTool({ name: 'check_in_habit', arguments: { habitId, date: '2026-12-20' } });

    const createdAuto = parseJson(
      await clientA.callTool({
        name: 'create_goal',
        arguments: {
          title: 'Ler 5 dias',
          kind: 'habit-days',
          habitId,
          target: 5,
          cadence: 'total',
          startDate: '2026-12-01',
          endDate: '2026-12-31',
          today: '2026-12-20'
        }
      })
    );
    const autoGoalId = (createdAuto.goal as { id: string }).id;
    expect((createdAuto.goal as { progress: { current: number } }).progress.current).toBe(1);

    const createdManual = parseJson(
      await clientA.callTool({
        name: 'create_goal',
        arguments: {
          title: 'Livros 2026',
          kind: 'manual',
          target: 12,
          current: 11,
          unit: 'livros',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          today: '2026-12-20'
        }
      })
    );
    const manualGoal = createdManual.goal as { id: string; createdAt: number; updatedAt: number };

    const doneRes = parseJson(
      await clientA.callTool({
        name: 'set_goal_progress',
        arguments: { goalId: manualGoal.id, current: 12, today: '2026-12-20' }
      })
    );
    expect((doneRes.goal as { doneAt?: number; createdAt: number; updatedAt: number }).doneAt).toBeTypeOf('number');
    expect((doneRes.goal as { createdAt: number }).createdAt).toBe(manualGoal.createdAt);
    expect((doneRes.goal as { updatedAt: number }).updatedAt).toBeGreaterThan(manualGoal.updatedAt);

    await clientA.callTool({ name: 'archive_goal', arguments: { goalId: manualGoal.id } });
    const archivedDoc = await getDoc(doc(dbA, 'artifacts', APP_ID, 'users', uidA, 'goals', manualGoal.id));
    expect(archivedDoc.exists()).toBe(true);
    expect(archivedDoc.data()?.archived).toBe(true);

    await clientA.callTool({ name: 'restore_goal', arguments: { goalId: manualGoal.id } });
    const restoredDoc = await getDoc(doc(dbA, 'artifacts', APP_ID, 'users', uidA, 'goals', manualGoal.id));
    expect(restoredDoc.exists()).toBe(true);
    expect('archived' in (restoredDoc.data() ?? {})).toBe(false);

    // Funções puras do app leem exatamente o que o MCP gravou
    const rawAuto = await getDoc(doc(dbA, 'artifacts', APP_ID, 'users', uidA, 'goals', autoGoalId));
    const normalizedAuto = normalizeGoal(rawAuto.data());
    expect(normalizedAuto).not.toBeNull();
    const snap = await storeA.loadSnapshot();
    const computed = computeGoalProgress(normalizedAuto!, snap.habits, snap.logs, snap.progress, snap.slips, fixedNow);
    expect(computed.current).toBe(1);
    expect(computed.habitMissing).toBe(false);

    // Isolamento: usuário B não acessa metas do usuário A
    await expect(
      getDoc(doc(dbB, 'artifacts', APP_ID, 'users', uidA, 'goals', autoGoalId))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });
});
