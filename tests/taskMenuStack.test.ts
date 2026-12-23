import { describe, expect, it, vi } from 'vitest';
import { createModalStack } from '@/lib/modalStack';

describe('TaskRow overflow menu na modalStack', () => {
  it('fecha apenas o menu no topo ao pressionar Voltar/closeTop, sem fechar a tela abaixo', () => {
    const stack = createModalStack();
    const closeParent = vi.fn();
    const closeMenu = vi.fn();

    const parentHandle = stack.register(closeParent);
    const menuHandle = stack.register(closeMenu);

    expect(stack.size()).toBe(2);
    expect(parentHandle.isTop()).toBe(false);
    expect(menuHandle.isTop()).toBe(true);

    // Primeiro Voltar fecha só o menu
    expect(stack.closeTop()).toBe(true);
    expect(closeMenu).toHaveBeenCalledTimes(1);
    expect(closeParent).not.toHaveBeenCalled();

    // Cleanup ao fechar o menu remove da pilha
    menuHandle.remove();
    expect(stack.size()).toBe(1);
    expect(parentHandle.isTop()).toBe(true);

    // Segundo Voltar fecha o modal de baixo
    expect(stack.closeTop()).toBe(true);
    expect(closeParent).toHaveBeenCalledTimes(1);
  });
});
