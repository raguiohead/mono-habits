/**
 * Gera o ID de um novo hábito. Usa `crypto.randomUUID()` (ou `getRandomValues` como alternativa)
 * em vez de `Date.now()`: dois hábitos criados no mesmo milissegundo, ou em dois aparelhos
 * sincronizados, nunca colidem. O prefixo `habit-` e o tamanho (≤ 100) seguem as regras do Firestore.
 */
export function newHabitId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return `habit-${c.randomUUID()}`;
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `habit-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
