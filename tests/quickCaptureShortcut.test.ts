import { describe, expect, it } from 'vitest';
import { isEditableTarget, shouldTriggerQuickCaptureKey } from '@/lib/quickCaptureShortcut';

describe('isEditableTarget', () => {
  it('identifica input, textarea, select e contenteditable como editáveis', () => {
    expect(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableTarget({
        tagName: 'SPAN',
        closest: (sel: string) => (sel.includes('contenteditable') ? {} : null)
      } as unknown as EventTarget)
    ).toBe(true);
  });

  it('retorna false para elementos comuns ou nulos', () => {
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isEditableTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
  });
});

describe('shouldTriggerQuickCaptureKey', () => {
  const baseCtx = { modalOpen: false, blocked: false };

  it('dispara para tecla n ou N sem modificadores em elemento não editável', () => {
    expect(shouldTriggerQuickCaptureKey({ key: 'n', target: { tagName: 'BODY' } as unknown as EventTarget }, baseCtx)).toBe(true);
    expect(shouldTriggerQuickCaptureKey({ key: 'N', target: { tagName: 'MAIN' } as unknown as EventTarget }, baseCtx)).toBe(true);
  });

  it('ignora modificadores, repetição, outras teclas e campo editável', () => {
    const body = { tagName: 'BODY' } as unknown as EventTarget;
    expect(shouldTriggerQuickCaptureKey({ key: 'n', ctrlKey: true, target: body }, baseCtx)).toBe(false);
    expect(shouldTriggerQuickCaptureKey({ key: 'n', altKey: true, target: body }, baseCtx)).toBe(false);
    expect(shouldTriggerQuickCaptureKey({ key: 'n', metaKey: true, target: body }, baseCtx)).toBe(false);
    expect(shouldTriggerQuickCaptureKey({ key: 'n', repeat: true, target: body }, baseCtx)).toBe(false);
    expect(shouldTriggerQuickCaptureKey({ key: 'k', target: body }, baseCtx)).toBe(false);
    expect(shouldTriggerQuickCaptureKey({ key: 'n', target: { tagName: 'INPUT' } as unknown as EventTarget }, baseCtx)).toBe(false);
  });

  it('ignora quando há modal aberto ou app bloqueado', () => {
    const body = { tagName: 'BODY' } as unknown as EventTarget;
    expect(shouldTriggerQuickCaptureKey({ key: 'n', target: body }, { modalOpen: true, blocked: false })).toBe(false);
    expect(shouldTriggerQuickCaptureKey({ key: 'n', target: body }, { modalOpen: false, blocked: true })).toBe(false);
  });
});
