import { parseDateKey, toDateKey } from '@/lib/dateUtils';
import { isValidTaskDate } from '@/lib/tasks';

export interface DateResolutionOptions {
  /** Data local explícita no formato YYYY-MM-DD (sobrescreve o dia atual). */
  today?: string;
  /** Fuso horário IANA (ex.: "America/Sao_Paulo"). Se omitido, usa o fuso local do processo. */
  timeZone?: string;
}

/**
 * Converte um instante `instant` para um objeto `Date` cujos getters locais
 * (`getFullYear`, `getMonth`, `getDate`, `getHours`, `getMinutes`) refletem o fuso `timeZone`.
 * Isso permite reusar as funções puras de `src/lib` (que usam getters locais) sem assumir UTC.
 */
function nowInTimeZone(instant: Date, timeZone: string): Date {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = formatter.formatToParts(instant);
  const pick = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  let hour = pick('hour');
  if (hour === 24) hour = 0;
  const minute = pick('minute');
  const second = pick('second');
  return new Date(year, month - 1, day, hour, minute, second, 0);
}

/**
 * Resolve a data/hora local de referência para as ferramentas do MCP.
 * Nunca assume UTC.
 */
export function resolveNow(options?: DateResolutionOptions, instant: Date = new Date()): Date {
  let base = instant;
  if (options?.timeZone) {
    try {
      base = nowInTimeZone(instant, options.timeZone);
    } catch {
      throw new Error(`Fuso horário inválido: "${options.timeZone}". Use um identificador IANA, como "America/Sao_Paulo".`);
    }
  }

  if (options?.today) {
    if (!isValidTaskDate(options.today)) {
      throw new Error(`Data inválida: "${options.today}". Use o formato YYYY-MM-DD.`);
    }
    const anchored = parseDateKey(options.today);
    anchored.setHours(base.getHours(), base.getMinutes(), base.getSeconds(), 0);
    return anchored;
  }

  return base;
}

export function resolveDateKey(
  dateKey: string | undefined,
  options?: DateResolutionOptions,
  instant: Date = new Date()
): string {
  if (dateKey !== undefined) {
    if (!isValidTaskDate(dateKey)) {
      throw new Error(`Data inválida: "${dateKey}". Use o formato YYYY-MM-DD.`);
    }
    return dateKey;
  }
  return toDateKey(resolveNow(options, instant));
}
