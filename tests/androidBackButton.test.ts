import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createModalStack } from '@/lib/modalStack';

const mockState = vi.hoisted(() => ({
  isNative: true,
  backCallback: null as (() => void) | null,
  removeFn: vi.fn(),
  addListener: vi.fn(),
  minimizeApp: vi.fn()
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mockState.isNative
  }
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: mockState.addListener,
    minimizeApp: mockState.minimizeApp
  }
}));

import {
  handleAndroidBackButton,
  isLockScreenActive,
  mountAndroidBackButton,
  registerLockScreenGuard
} from '@/lib/androidBackButton';
import { modalStack } from '@/lib/modalStack';

describe('modalStack', () => {
  it('mantém ordem LIFO e fecha somente a janela do topo', () => {
    const stack = createModalStack();
    const closeFirst = vi.fn();
    const closeSecond = vi.fn();

    const h1 = stack.register(closeFirst);
    const h2 = stack.register(closeSecond);

    expect(stack.size()).toBe(2);
    expect(h1.isTop()).toBe(false);
    expect(h2.isTop()).toBe(true);

    expect(stack.closeTop()).toBe(true);
    expect(closeSecond).toHaveBeenCalledTimes(1);
    expect(closeFirst).not.toHaveBeenCalled();

    // closeTop não remove automaticamente (o unmount do React faz isso)
    expect(stack.size()).toBe(2);
    h2.remove();
    expect(h1.isTop()).toBe(true);
    expect(stack.closeTop()).toBe(true);
    expect(closeFirst).toHaveBeenCalledTimes(1);
  });

  it('suporta remoção fora de ordem e remoção repetida', () => {
    const stack = createModalStack();
    const closeA = vi.fn();
    const closeB = vi.fn();
    const closeC = vi.fn();

    const hA = stack.register(closeA);
    const hB = stack.register(closeB);
    const hC = stack.register(closeC);

    hB.remove();
    hB.remove(); // idempotente
    expect(stack.size()).toBe(2);
    expect(hC.isTop()).toBe(true);

    stack.closeTop();
    expect(closeC).toHaveBeenCalledTimes(1);
    expect(closeB).not.toHaveBeenCalled();
    expect(closeA).not.toHaveBeenCalled();

    hC.remove();
    expect(hA.isTop()).toBe(true);
    hA.remove();
    expect(stack.size()).toBe(0);
  });

  it('retorna false quando a pilha está vazia', () => {
    const stack = createModalStack();
    expect(stack.closeTop()).toBe(false);
    expect(stack.size()).toBe(0);
  });

  it('expõe o toastHost da janela do topo e notifica assinantes ao mudar', () => {
    const stack = createModalStack();
    const listener = vi.fn();
    const unsubscribe = stack.subscribe(listener);

    const hostA = { id: 'a' } as unknown as HTMLElement;
    const hostB = { id: 'b' } as unknown as HTMLElement;

    expect(stack.getTopToastHost()).toBeNull();

    const hA = stack.register(() => {}, hostA);
    expect(stack.getTopToastHost()).toBe(hostA);
    expect(listener).toHaveBeenCalledTimes(1);

    // Modal sem host no topo cai para o host do modal abaixo
    const hNoHost = stack.register(() => {});
    expect(stack.getTopToastHost()).toBe(hostA);
    expect(listener).toHaveBeenCalledTimes(2);

    // Definir o mesmo host não notifica em duplicidade
    hNoHost.setToastHost(null);
    expect(listener).toHaveBeenCalledTimes(2);

    hNoHost.setToastHost(hostB);
    expect(stack.getTopToastHost()).toBe(hostB);
    expect(listener).toHaveBeenCalledTimes(3);

    hNoHost.remove();
    expect(stack.getTopToastHost()).toBe(hostA);
    expect(listener).toHaveBeenCalledTimes(4);

    hA.remove();
    expect(stack.getTopToastHost()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(5);

    // Remover de novo não notifica
    hA.remove();
    expect(listener).toHaveBeenCalledTimes(5);

    unsubscribe();
    const hC = stack.register(() => {}, hostA);
    expect(listener).toHaveBeenCalledTimes(5);
    hC.remove();
  });

  it('permite voltar uma etapa interna antes de fechar a janela no segundo Voltar', () => {
    const stack = createModalStack();
    let step: 'main' | 'section' = 'section';
    const closeModal = vi.fn();
    const handleDismiss = () => {
      if (step === 'section') {
        step = 'main';
      } else {
        closeModal();
      }
    };

    const handle = stack.register(handleDismiss);
    expect(stack.closeTop()).toBe(true);
    expect(step).toBe('main');
    expect(closeModal).not.toHaveBeenCalled();

    expect(stack.closeTop()).toBe(true);
    expect(closeModal).toHaveBeenCalledTimes(1);

    handle.remove();
    expect(stack.size()).toBe(0);
  });
});

describe('androidBackButton', () => {
  beforeEach(() => {
    mockState.isNative = true;
    mockState.backCallback = null;
    mockState.removeFn.mockReset();
    mockState.addListener.mockReset();
    mockState.minimizeApp.mockReset();
    mockState.addListener.mockImplementation((_event: string, cb: () => void) => {
      mockState.backCallback = cb;
      return Promise.resolve({ remove: mockState.removeFn });
    });
  });

  it('com janela aberta fecha somente a do topo e não minimiza o app', () => {
    const stack = createModalStack();
    const closeFirst = vi.fn();
    const closeSecond = vi.fn();
    stack.register(closeFirst);
    stack.register(closeSecond);

    handleAndroidBackButton(stack, mockState.minimizeApp, () => false);

    expect(closeSecond).toHaveBeenCalledTimes(1);
    expect(closeFirst).not.toHaveBeenCalled();
    expect(mockState.minimizeApp).not.toHaveBeenCalled();
  });

  it('sem janela aberta minimiza o app', () => {
    const stack = createModalStack();

    handleAndroidBackButton(stack, mockState.minimizeApp, () => false);

    expect(mockState.minimizeApp).toHaveBeenCalledTimes(1);
  });

  it('com bloqueio ativo minimiza o app e não fecha janelas por trás', () => {
    const stack = createModalStack();
    const closeBehind = vi.fn();
    stack.register(closeBehind);

    const release = registerLockScreenGuard();
    expect(isLockScreenActive()).toBe(true);

    handleAndroidBackButton(stack, mockState.minimizeApp);

    expect(closeBehind).not.toHaveBeenCalled();
    expect(mockState.minimizeApp).toHaveBeenCalledTimes(1);

    release();
    release(); // idempotente
    expect(isLockScreenActive()).toBe(false);
  });

  it('não registra listener fora de plataforma nativa', () => {
    mockState.isNative = false;
    const cleanup = mountAndroidBackButton();
    expect(mockState.addListener).not.toHaveBeenCalled();
    cleanup();
  });

  it('registra listener nativo, despacha evento backButton e remove no unmount', async () => {
    const closeModal = vi.fn();
    const handle = modalStack.register(closeModal);

    const cleanup = mountAndroidBackButton();
    expect(mockState.addListener).toHaveBeenCalledTimes(1);
    expect(mockState.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));

    // Aguarda resolução da Promise de addListener
    await Promise.resolve();

    mockState.backCallback?.();
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(mockState.minimizeApp).not.toHaveBeenCalled();

    handle.remove();
    cleanup();
    expect(mockState.removeFn).toHaveBeenCalledTimes(1);
  });

  it('remove listener se desmontar antes da Promise de addListener resolver (StrictMode)', async () => {
    let resolveListener!: (handle: { remove: () => void }) => void;
    mockState.addListener.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveListener = resolve;
        })
    );

    const cleanup = mountAndroidBackButton();
    cleanup();

    resolveListener({ remove: mockState.removeFn });
    await Promise.resolve();
    await Promise.resolve();

    expect(mockState.removeFn).toHaveBeenCalledTimes(1);
  });
});
