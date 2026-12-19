/** Retorna a forma singular ou plural em pt-BR (1 → singular; 0 e >= 2 → plural) */
export function pluralWord(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

/** Formata contagem com unidade: "1 dia", "0 dias", "5 dias" */
export function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${pluralWord(count, singular, plural)}`;
}

/** Formata fração com unidade concordando com o alvo: "0/1 pomo", "1/2 pomos", "0/1 foco", "2/3 focos" */
export function formatFractionUnit(
  current: number,
  target: number,
  singular: string,
  plural: string
): string {
  return `${current}/${target} ${pluralWord(target, singular, plural)}`;
}
