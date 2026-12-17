import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getPlatformMock, isAvailableMock, authenticateMock } = vi.hoisted(() => ({
  getPlatformMock: vi.fn<() => string>(() => 'android'),
  isAvailableMock: vi.fn<() => Promise<{ available: boolean }>>(async () => ({ available: true })),
  authenticateMock: vi.fn<(opts?: { title?: string }) => Promise<{ verified: boolean }>>(async () => ({
    verified: true
  }))
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: getPlatformMock },
  registerPlugin: () => ({ isAvailable: isAvailableMock, authenticate: authenticateMock })
}));

import {
  NATIVE_BIOMETRIC_ID,
  isBiometricSupported,
  registerBiometric,
  verifyBiometric
} from '@/lib/webauthnLock';

describe('biometria nativa no Android', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getPlatformMock.mockReturnValue('android');
    isAvailableMock.mockResolvedValue({ available: true });
    authenticateMock.mockResolvedValue({ verified: true });
  });

  it('usa o plugin nativo para saber se há biometria', async () => {
    expect(await isBiometricSupported()).toBe(true);
    isAvailableMock.mockResolvedValue({ available: false });
    expect(await isBiometricSupported()).toBe(false);
  });

  it('trata falha do plugin como biometria indisponível', async () => {
    isAvailableMock.mockRejectedValue(new Error('not implemented'));
    expect(await isBiometricSupported()).toBe(false);
  });

  it('ativar pede a biometria e guarda o marcador nativo', async () => {
    expect(await registerBiometric()).toBe(NATIVE_BIOMETRIC_ID);
    expect(authenticateMock).toHaveBeenCalledTimes(1);
  });

  it('ativar cancelado não guarda nada', async () => {
    authenticateMock.mockResolvedValue({ verified: false });
    expect(await registerBiometric()).toBeNull();
    authenticateMock.mockRejectedValue(new Error('boom'));
    expect(await registerBiometric()).toBeNull();
  });

  it('desbloqueia só com verificação confirmada', async () => {
    expect(await verifyBiometric(NATIVE_BIOMETRIC_ID)).toBe(true);
    authenticateMock.mockResolvedValue({ verified: false });
    expect(await verifyBiometric(NATIVE_BIOMETRIC_ID)).toBe(false);
  });

  it('credencial WebAuthn antiga não desbloqueia no Android', async () => {
    expect(await verifyBiometric('abc123')).toBe(false);
    expect(authenticateMock).not.toHaveBeenCalled();
  });

  it('o marcador nativo não desbloqueia fora do Android', async () => {
    getPlatformMock.mockReturnValue('web');
    expect(await verifyBiometric(NATIVE_BIOMETRIC_ID)).toBe(false);
    expect(authenticateMock).not.toHaveBeenCalled();
  });
});
