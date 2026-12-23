import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { HabitsProvider, useHabits } from '@/context/HabitsContext';
import { GoalsProvider, useGoals } from '@/context/GoalsContext';
import { TasksProvider } from '@/context/TasksContext';
import { CalendarProvider } from '@/context/CalendarContext';
import { PomoProvider } from '@/context/PomoContext';
import { SettingsProvider } from '@/context/SettingsContext';
import { LockProvider } from '@/context/LockContext';
import { Header } from '@/components/Header';
import { DesktopSidebar } from '@/components/DesktopSidebar';
import { DESKTOP_MEDIA_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { DailyFocus } from '@/components/DailyFocus';
import { PrivacyPolicy, PRIVACY_UPDATED_AT } from '@/components/PrivacyPolicy';
import { WelcomeModal } from '@/components/WelcomeModal';
import { getAcceptedPolicyVersion, setAcceptedPolicyVersion } from '@/lib/storage';
import { MilestoneWatcher } from '@/components/MilestoneWatcher';
import { MonolithWatcher } from '@/components/MonolithWatcher';
import { DayCompleteEffect } from '@/components/DayCompleteEffect';
import { ReminderScheduler } from '@/components/ReminderScheduler';
import { PushListener } from '@/components/PushListener';
import { logUsage } from '@/lib/usageClient';
import { CompletionQueueSync } from '@/components/CompletionQueueSync';
import { HomeWidgetSync } from '@/components/HomeWidgetSync';
import { DeleteConfirmModal } from '@/components/DeleteConfirmModal';
import { DeleteGoalModal } from '@/components/DeleteGoalModal';
import { HabitDetailModal } from '@/components/HabitDetailModal';
import { BottomNav } from '@/components/BottomNav';
import { CreateChoiceModal, type CreateSheetMode } from '@/components/CreateChoiceModal';
import { Toast } from '@/components/Toast';
import { UpdateNotice } from '@/components/UpdateNotice';
import { ListConflictModal } from '@/components/ListConflictModal';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import {
  consumeUrlQuickCapture,
  listenNativeQuickCapture,
  shouldTriggerQuickCaptureKey
} from '@/lib/quickCaptureShortcut';
import { modalStack } from '@/lib/modalStack';
import { mountAndroidBackButton } from '@/lib/androidBackButton';
import { type Habit } from '@/types/habit';
import { type Goal } from '@/types/goal';

// Telas e modais carregados sob demanda: a primeira abertura baixa só o Foco
const ConsistencyView = lazy(() => import('@/components/ConsistencyView').then((m) => ({ default: m.ConsistencyView })));
const PomoView = lazy(() => import('@/components/PomoView').then((m) => ({ default: m.PomoView })));
const ManageHabits = lazy(() => import('@/components/ManageHabits').then((m) => ({ default: m.ManageHabits })));
const HabitModal = lazy(() => import('@/components/HabitModal').then((m) => ({ default: m.HabitModal })));
const GoalModal = lazy(() => import('@/components/GoalModal').then((m) => ({ default: m.GoalModal })));
const SettingsModal = lazy(() => import('@/components/SettingsModal').then((m) => ({ default: m.SettingsModal })));

const MainContent: React.FC = () => {
  const {
    activeTab,
    saveHabit,
    deleteHabit,
    initialLoaded
  } = useHabits();
  const { deleteGoal, detachHabit } = useGoals();

  // Estados dos modais
  const [isHabitModalOpen, setIsHabitModalOpen] = useState(false);
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [goalInitialHabitId, setGoalInitialHabitId] = useState<string | null>(null);
  const [goalToDelete, setGoalToDelete] = useState<Goal | null>(null);
  const [createSheetMode, setCreateSheetMode] = useState<CreateSheetMode | null>(null);
  const [pendingShortcutCapture, setPendingShortcutCapture] = useState(() => consumeUrlQuickCapture());
  // Estatística anônima (só com consentimento): qual aba foi aberta
  useEffect(() => {
    logUsage('screen_view', { tab: activeTab });
  }, [activeTab]);
  // Voltar ao topo apenas ao trocar de aba (reabrir a mesma não altera o scroll)
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab;
      window.scrollTo(0, 0);
    }
  }, [activeTab]);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [detailHabitId, setDetailHabitId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState(() => getAcceptedPolicyVersion() !== PRIVACY_UPDATED_AT);
  const [habitToDelete, setHabitToDelete] = useState<Habit | null>(null);

  // Atalho nativo do Android ("Nova tarefa")
  useEffect(() => {
    return listenNativeQuickCapture(() => {
      setPendingShortcutCapture(true);
    });
  }, []);

  // Abre captura rápida assim que o app estiver pronto (e fora da tela de boas-vindas)
  useEffect(() => {
    if (pendingShortcutCapture && !showWelcome) {
      setPendingShortcutCapture(false);
      setDetailHabitId(null);
      setIsHabitModalOpen(false);
      setIsSettingsOpen(false);
      setCreateSheetMode('task');
    }
  }, [pendingShortcutCapture, showWelcome]);

  const handleOpenCreateModal = () => {
    setDetailHabitId(null);
    setEditingHabit(null);
    setIsHabitModalOpen(true);
  };

  const handleOpenCreateChoice = () => {
    setDetailHabitId(null);
    setCreateSheetMode('choose');
  };

  // Atalho de teclado `N` para abrir a captura rápida no desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        shouldTriggerQuickCaptureKey(e, {
          modalOpen: modalStack.size() > 0 || Boolean(createSheetMode) || isHabitModalOpen || isSettingsOpen || Boolean(detailHabitId) || Boolean(habitToDelete),
          blocked: showWelcome
        })
      ) {
        e.preventDefault();
        setDetailHabitId(null);
        setCreateSheetMode('choose');
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [createSheetMode, isHabitModalOpen, isSettingsOpen, detailHabitId, habitToDelete, showWelcome]);

  const handleOpenHabitDetail = (habitId: string) => {
    setDetailHabitId(habitId);
  };

  const handleOpenEditModal = (habit: Habit) => {
    setDetailHabitId(null);
    setEditingHabit(habit);
    setIsHabitModalOpen(true);
  };

  const handleConfirmDelete = (habit: Habit) => {
    setDetailHabitId(null);
    setHabitToDelete(habit);
  };

  const handleOpenCreateGoal = (habitId?: string) => {
    setDetailHabitId(null);
    setEditingGoal(null);
    setGoalInitialHabitId(habitId ?? null);
    setIsGoalModalOpen(true);
  };

  const handleOpenEditGoal = (goal: Goal) => {
    setDetailHabitId(null);
    setEditingGoal(goal);
    setGoalInitialHabitId(null);
    setIsGoalModalOpen(true);
  };

  const executeDeleteGoal = async () => {
    if (goalToDelete) {
      await deleteGoal(goalToDelete.id);
      setGoalToDelete(null);
    }
  };

  const isDesktop = useMediaQuery(DESKTOP_MEDIA_QUERY);

  const executeDelete = async () => {
    if (habitToDelete) {
      const id = habitToDelete.id;
      await deleteHabit(id);
      await detachHabit(id);
      setHabitToDelete(null);
    }
  };

  return (
    <div className="min-h-screen transition-colors duration-200 font-sans selection:bg-zinc-500 selection:text-white bg-[#FAFAFA] dark:bg-[#09090B] text-[#09090B] dark:text-[#FAFAFA] lg:flex">
      {/* Navegação Lateral Fixa (Desktop >= 1024px); fora do DOM no celular */}
      {isDesktop && (
        <DesktopSidebar
          onOpenCreateModal={handleOpenCreateChoice}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
      )}

      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] sm:pt-[calc(2.5rem+env(safe-area-inset-top,0px))] pb-24 md:pb-12 space-y-6 lg:max-w-none lg:mx-0 lg:flex-1 lg:min-w-0 lg:px-6 xl:px-8 2xl:px-10 lg:py-8 lg:pb-10">
        {/* Cabeçalho (Mobile e Tablet < 1024px) */}
        <Header onOpenSettings={() => setIsSettingsOpen(true)} />

        {/* Conteúdo Principal ou Skeleton */}
        {!initialLoaded ? (
          <SkeletonLoader />
        ) : (
          <main className="transition-opacity duration-200">
            {activeTab === 'today' && (
              <DailyFocus
                onOpenCreateModal={handleOpenCreateModal}
                onOpenEditModal={handleOpenEditModal}
                onOpenHabitDetail={handleOpenHabitDetail}
              />
            )}
            <Suspense fallback={<SkeletonLoader />}>
              {activeTab === 'stats' && <ConsistencyView />}
              {activeTab === 'pomo' && <PomoView />}
              {activeTab === 'manage' && (
                <ManageHabits
                  onOpenCreateModal={handleOpenCreateModal}
                  onOpenEditModal={handleOpenEditModal}
                  onOpenHabitDetail={handleOpenHabitDetail}
                  onConfirmDelete={handleConfirmDelete}
                  onOpenCreateGoal={() => handleOpenCreateGoal()}
                  onOpenEditGoal={handleOpenEditGoal}
                  onConfirmDeleteGoal={setGoalToDelete}
                />
              )}
            </Suspense>
          </main>
        )}
      </div>

      {/* Faixa da barra de status: no Android 15+ ela é transparente e o conteúdo rolado passaria por baixo */}
      <div
        aria-hidden="true"
        data-testid="status-bar-scrim"
        className="fixed top-0 inset-x-0 z-30 h-[env(safe-area-inset-top,0px)] bg-[#FAFAFA] dark:bg-[#09090B]"
      />

      {/* Navegação Inferior (Mobile Thumb Zone) */}
      <BottomNav onOpenCreateModal={handleOpenCreateChoice} />

      {/* Notificação Toast */}
      <Toast />

      {/* Sheet de criação (Tarefa / Hábito) ou captura direta por atalho */}
      {createSheetMode && (
        <CreateChoiceModal
          initialMode={createSheetMode}
          onClose={() => setCreateSheetMode(null)}
          onSelectHabit={handleOpenCreateModal}
        />
      )}

      {/* Modais */}
      <Suspense fallback={null}>
        {isHabitModalOpen && (
          <HabitModal
            isOpen={isHabitModalOpen}
            onClose={() => setIsHabitModalOpen(false)}
            onSave={saveHabit}
            initialHabit={editingHabit}
          />
        )}
        {isGoalModalOpen && (
          <GoalModal
            isOpen={isGoalModalOpen}
            onClose={() => setIsGoalModalOpen(false)}
            initialGoal={editingGoal}
            initialHabitId={goalInitialHabitId}
          />
        )}
        {isSettingsOpen && <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />}
      </Suspense>

      <ReminderScheduler />
      <PushListener />
      <CompletionQueueSync />
      <HomeWidgetSync />
      <DayCompleteEffect />
      <MilestoneWatcher />
      <MonolithWatcher />
      <UpdateNotice />
      <ListConflictModal />

      {showWelcome && (
        <WelcomeModal
          onAccept={() => {
            setAcceptedPolicyVersion(PRIVACY_UPDATED_AT);
            setShowWelcome(false);
          }}
        />
      )}

      <HabitDetailModal
        habitId={detailHabitId}
        onClose={() => setDetailHabitId(null)}
        onEdit={handleOpenEditModal}
        onConfirmDelete={handleConfirmDelete}
        onCreateGoalForHabit={(habitId) => handleOpenCreateGoal(habitId)}
      />

      <DeleteConfirmModal
        habit={habitToDelete}
        onClose={() => setHabitToDelete(null)}
        onConfirm={executeDelete}
      />

      <DeleteGoalModal
        goal={goalToDelete}
        onClose={() => setGoalToDelete(null)}
        onConfirm={executeDeleteGoal}
      />
    </div>
  );
};

/** Página pública da política de privacidade (URL exigida por lojas e telas de consentimento do Google) */
const isPrivacyRoute = () => window.location.pathname.replace(/\/+$/, '') === '/privacidade';

export default function App() {
  useEffect(() => mountAndroidBackButton(), []);

  if (isPrivacyRoute()) {
    return <PrivacyPolicy />;
  }
  return (
    <SettingsProvider>
      {/* O bloqueio fica acima dos dados: bloqueado, nada sensível é montado */}
      <LockProvider>
        <HabitsProvider>
          <GoalsProvider>
            <TasksProvider>
              <CalendarProvider>
                <PomoProvider>
                  <MainContent />
                </PomoProvider>
              </CalendarProvider>
            </TasksProvider>
          </GoalsProvider>
        </HabitsProvider>
      </LockProvider>
    </SettingsProvider>
  );
}
