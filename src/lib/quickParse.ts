import { DAYS_SHORT, addDays, parseDateKey, toDateKey } from './dateUtils';
import { MAX_TASK_POMOS, MIN_TASK_POMOS } from './tasks';

export type QuickMatchKind = 'date' | 'time' | 'pomos';

export interface QuickMatch {
  text: string;
  kind: QuickMatchKind;
}

export interface QuickParseOptions {
  /** Tipos de reconhecimento ignorados (ex.: quando o usuário toca num chip para descartar) */
  ignore?: QuickMatchKind[];
}

export interface QuickParseResult {
  title: string;
  dueDate?: string;
  dueTime?: string;
  estimatedPomos?: number;
  matches: QuickMatch[];
}

interface MatchedSpan {
  start: number;
  end: number;
  kind: QuickMatchKind;
}

const WEEKDAY_MAP: Record<string, number> = {
  domingo: 0,
  segunda: 1,
  terca: 2,
  quarta: 3,
  quinta: 4,
  sexta: 5,
  sabado: 6
};

/**
 * Normaliza texto para minúsculas sem acentos mantendo o mapeamento exato
 * de cada índice normalizado para o índice correspondente na string original.
 */
function normalizeWithMap(text: string): { norm: string; indexMap: number[] } {
  let norm = '';
  const indexMap: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const stripped = ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (stripped.length === 0) {
      // Marca combinante isolada (NFD): pertence ao caractere anterior
      continue;
    }
    for (let j = 0; j < stripped.length; j++) {
      norm += stripped[j];
      indexMap.push(i);
    }
  }
  indexMap.push(text.length);

  return { norm, indexMap };
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[a-z0-9]/.test(ch));
}

function isBounded(norm: string, start: number, end: number): boolean {
  return !isWordChar(norm[start - 1]) && !isWordChar(norm[end]);
}

function overlaps(spans: MatchedSpan[], start: number, end: number): boolean {
  return spans.some((s) => start < s.end && end > s.start);
}

/**
 * Expande o início do trecho reconhecido para englobar uma preposição colada antes dele
 * (ex.: "na sexta", "às 19h", "dia 20/12"), exigindo fronteira de palavra antes da preposição
 * para nunca morder finais de palavras como "perna" ("na") ou "notas" ("as").
 */
function expandLeadingPreposition(
  norm: string,
  start: number,
  prepositions: readonly string[],
  spans: MatchedSpan[]
): number {
  const before = norm.slice(0, start);
  for (const prep of prepositions) {
    const m = before.match(new RegExp(`(?:^|[^a-z0-9])(${prep}\\s+)$`));
    if (m) {
      const candidateStart = start - m[1].length;
      if (!overlaps(spans, candidateStart, start)) {
        return candidateStart;
      }
    }
  }
  return start;
}

function buildValidDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

function formatHHMM(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function nextWeekdayDate(now: Date, targetDow: number, nextWeek: boolean): Date {
  const currentDow = now.getDay();
  let diff = (targetDow - currentDow + 7) % 7;
  if (diff === 0) diff = 7;
  if (nextWeek) diff += 7;
  return addDays(now, diff);
}

function matchDate(
  norm: string,
  now: Date,
  spans: MatchedSpan[]
): { dueDate: string; span: MatchedSpan } | null {
  const todayKey = toDateKey(now);

  // 1. dd/mm/aaaa ou dd/mm (com preposição opcional: "no dia", "dia", "em", "para", "pra")
  const dateNumericRe = /(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/g;
  for (const m of norm.matchAll(dateNumericRe)) {
    const rawStart = m.index!;
    const end = rawStart + m[0].length;
    if (!isBounded(norm, rawStart, end)) continue;
    // Evita casar frações ou versões tipo 1/2/3
    if (norm[end] === '/' || norm[rawStart - 1] === '/') continue;
    if (overlaps(spans, rawStart, end)) continue;

    const day = Number(m[1]);
    const month = Number(m[2]);
    const explicitYear = m[3] ? Number(m[3]) : undefined;

    let resolved: Date | null = null;
    if (explicitYear !== undefined) {
      if (explicitYear < 1900 || explicitYear > 2100) continue;
      resolved = buildValidDate(explicitYear, month, day);
    } else {
      const baseYear = now.getFullYear();
      const thisYear = buildValidDate(baseYear, month, day);
      if (thisYear) {
        if (toDateKey(thisYear) >= todayKey) {
          resolved = thisYear;
        } else {
          resolved = buildValidDate(baseYear + 1, month, day);
        }
      } else if (day === 29 && month === 2) {
        // 29/02 em ano não bissexto -> próximo ano bissexto
        for (let offset = 1; offset <= 4; offset++) {
          const leap = buildValidDate(baseYear + offset, 2, 29);
          if (leap && toDateKey(leap) >= todayKey) {
            resolved = leap;
            break;
          }
        }
      }
    }

    if (resolved) {
      const start = expandLeadingPreposition(
        norm,
        rawStart,
        ['no\\s+dia', 'dia', 'em', 'para', 'pra'],
        spans
      );
      return {
        dueDate: toDateKey(resolved),
        span: { start, end, kind: 'date' }
      };
    }
  }

  // 2. "depois de amanha" (antes de "amanha" para não casar só o sufixo)
  const afterTomorrowRe = /depois\s+de\s+amanha/g;
  for (const m of norm.matchAll(afterTomorrowRe)) {
    const rawStart = m.index!;
    const end = rawStart + m[0].length;
    if (!isBounded(norm, rawStart, end) || overlaps(spans, rawStart, end)) continue;
    const start = expandLeadingPreposition(norm, rawStart, ['para', 'pra'], spans);
    return {
      dueDate: toDateKey(addDays(now, 2)),
      span: { start, end, kind: 'date' }
    };
  }

  // 3. "amanha" e "hoje"
  const relativeRe = /(amanha|hoje)/g;
  for (const m of norm.matchAll(relativeRe)) {
    const rawStart = m.index!;
    const end = rawStart + m[0].length;
    if (!isBounded(norm, rawStart, end) || overlaps(spans, rawStart, end)) continue;
    const start = expandLeadingPreposition(norm, rawStart, ['para', 'pra'], spans);
    const word = m[1];
    const date = word === 'amanha' ? addDays(now, 1) : now;
    return {
      dueDate: toDateKey(date),
      span: { start, end, kind: 'date' }
    };
  }

  // 4. Dias da semana (com ou sem "-feira"/" feira" e opcional "que vem")
  const weekdayRe =
    /(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:(?:-|\s+)feira)?(\s+que\s+vem)?/g;
  for (const m of norm.matchAll(weekdayRe)) {
    const rawStart = m.index!;
    const end = rawStart + m[0].length;
    if (!isBounded(norm, rawStart, end) || overlaps(spans, rawStart, end)) continue;
    const start = expandLeadingPreposition(norm, rawStart, ['na', 'no', 'para', 'pra'], spans);
    const dow = WEEKDAY_MAP[m[1]];
    const nextWeek = Boolean(m[2]);
    return {
      dueDate: toDateKey(nextWeekdayDate(now, dow, nextWeek)),
      span: { start, end, kind: 'date' }
    };
  }

  return null;
}

function matchPomos(
  norm: string,
  spans: MatchedSpan[]
): { estimatedPomos: number; span: MatchedSpan } | null {
  const pomosRe = /(\d{1,2})\s*(?:pomos?|p)/g;
  for (const m of norm.matchAll(pomosRe)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (!isBounded(norm, start, end) || overlaps(spans, start, end)) continue;
    const count = Number(m[1]);
    if (count < MIN_TASK_POMOS || count > MAX_TASK_POMOS) continue;
    return {
      estimatedPomos: count,
      span: { start, end, kind: 'pomos' }
    };
  }
  return null;
}

function matchTime(
  norm: string,
  spans: MatchedSpan[]
): { dueTime: string; span: MatchedSpan } | null {
  // 1. meio-dia / meia-noite
  const specialRe = /(meio[\s-]dia|meia[\s-]noite)/g;
  for (const m of norm.matchAll(specialRe)) {
    const rawStart = m.index!;
    const end = rawStart + m[0].length;
    if (!isBounded(norm, rawStart, end) || overlaps(spans, rawStart, end)) continue;
    const isNoon = m[1].startsWith('meio');
    const start = expandLeadingPreposition(norm, rawStart, isNoon ? ['ao'] : ['a'], spans);
    return { dueTime: isNoon ? '12:00' : '00:00', span: { start, end, kind: 'time' } };
  }

  // 2. HH:MM (ex.: 19:30, 07:05, às 19:30)
  const colonRe = /(\d{1,2}):(\d{2})/g;
  for (const m of norm.matchAll(colonRe)) {
    const rawStart = m.index!;
    const end = rawStart + m[0].length;
    if (!isBounded(norm, rawStart, end) || overlaps(spans, rawStart, end)) continue;
    if (norm[rawStart - 1] === ':' || norm[end] === ':') continue;
    const hours = Number(m[1]);
    const minutes = Number(m[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) continue;
    const start = expandLeadingPreposition(norm, rawStart, ['as'], spans);
    return { dueTime: formatHHMM(hours, minutes), span: { start, end, kind: 'time' } };
  }

  // 3. HHh / HHhMM (ex.: 19h, 19h30, às 9h, as 9h15)
  const hRe = /(\d{1,2})\s*h(?:(\d{2}))?/g;
  for (const m of norm.matchAll(hRe)) {
    const rawStart = m.index!;
    const end = rawStart + m[0].length;
    if (!isBounded(norm, rawStart, end) || overlaps(spans, rawStart, end)) continue;
    const hours = Number(m[1]);
    const minutes = m[2] !== undefined ? Number(m[2]) : 0;
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) continue;
    const start = expandLeadingPreposition(norm, rawStart, ['as'], spans);
    return { dueTime: formatHHMM(hours, minutes), span: { start, end, kind: 'time' } };
  }

  // 4. "às 7" / "as 7" / "às 8 da noite" / "as 10 horas"
  // Para não confundir o artigo "as" (ex.: "revisar as 2 provas"), só aceita quando
  // o número é seguido de sufixo de hora/período ("horas", "hrs", "hr", "da manha/tarde/noite"),
  // pontuação ou fim do texto.
  const asHourRe =
    /as\s+(\d{1,2})(?:\s+(horas)|\s*(hrs|hr))?(?:\s+da\s+(manha|tarde|noite))?/g;
  for (const m of norm.matchAll(asHourRe)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (!isBounded(norm, start, end) || overlaps(spans, start, end)) continue;
    // Evita capturar "as 18/12" ou "as 7:30" parciais
    if (norm[end] === '/' || norm[end] === ':') continue;

    const unit = m[2] || m[3];
    const period = m[4];
    if (!unit && !period) {
      const rest = norm.slice(end);
      const isEndOrPunct = /^\s*(?:$|[,.;!?)\]\-–—·])/.test(rest);
      if (!isEndOrPunct) continue;
    }

    let hours = Number(m[1]);
    if (hours < 0 || hours > 23) continue;
    if ((period === 'tarde' || period === 'noite') && hours >= 1 && hours <= 11) {
      hours += 12;
    }
    return { dueTime: formatHHMM(hours, 0), span: { start, end, kind: 'time' } };
  }

  return null;
}

/**
 * Remove os trechos reconhecidos do texto original preservando capitalização e acentos.
 */
function stripSpans(original: string, spans: MatchedSpan[], indexMap: number[]): string {
  if (spans.length === 0) return original.trim();

  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;

  for (const span of sorted) {
    const origStart = indexMap[span.start];
    const origEnd = indexMap[span.end];
    if (origStart > cursor) {
      out += original.slice(cursor, origStart);
    }
    out += ' ';
    cursor = Math.max(cursor, origEnd);
  }
  if (cursor < original.length) {
    out += original.slice(cursor);
  }

  return out
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/^[\s,;\-–—:·]+|[\s,;\-–—:·]+$/g, '')
    .trim();
}

/**
 * Interpreta uma frase em linguagem natural para captura rápida de tarefa:
 * extrai data, hora e estimativa de pomos, removendo os trechos reconhecidos do título.
 * Se nada sobrar para o título, devolve o texto original intacto sem reconhecimentos.
 */
export function parseQuickTask(
  text: string,
  now: Date = new Date(),
  options?: QuickParseOptions
): QuickParseResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { title: '', matches: [] };
  }

  const ignored = new Set<QuickMatchKind>(options?.ignore ?? []);
  const { norm, indexMap } = normalizeWithMap(text);
  const spans: MatchedSpan[] = [];

  let dueDate: string | undefined;
  let dueTime: string | undefined;
  let estimatedPomos: number | undefined;

  if (!ignored.has('date')) {
    const dateMatch = matchDate(norm, now, spans);
    if (dateMatch) {
      dueDate = dateMatch.dueDate;
      spans.push(dateMatch.span);
    }
  }

  if (!ignored.has('pomos')) {
    const pomosMatch = matchPomos(norm, spans);
    if (pomosMatch) {
      estimatedPomos = pomosMatch.estimatedPomos;
      spans.push(pomosMatch.span);
    }
  }

  // dueTime só existe com dueDate; se o usuário descartou 'date', não reconhece hora isolada
  if (!ignored.has('time') && !ignored.has('date')) {
    const timeMatch = matchTime(norm, spans);
    if (timeMatch) {
      dueTime = timeMatch.dueTime;
      spans.push(timeMatch.span);
    }
  }

  // Só hora, sem data: hoje se a hora ainda não passou, senão amanhã
  if (dueTime && !dueDate) {
    const [hh, mm] = dueTime.split(':').map(Number);
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    dueDate = candidate.getTime() > now.getTime() ? toDateKey(now) : toDateKey(addDays(now, 1));
  }

  const cleanedTitle = stripSpans(text, spans, indexMap);

  // O título nunca fica vazio: mantém o texto original e descarta reconhecimentos
  if (!cleanedTitle) {
    return { title: trimmed, matches: [] };
  }

  const sortedSpans = [...spans].sort((a, b) => a.start - b.start);
  const matches: QuickMatch[] = sortedSpans.map((span) => ({
    text: text.slice(indexMap[span.start], indexMap[span.end]).trim(),
    kind: span.kind
  }));

  return {
    title: cleanedTitle,
    ...(dueDate ? { dueDate } : {}),
    ...(dueTime ? { dueTime } : {}),
    ...(estimatedPomos !== undefined ? { estimatedPomos } : {}),
    matches
  };
}

/**
 * Formata uma data reconhecida para o texto amigável do chip de prévia
 * (ex.: "Hoje", "Amanhã", "Qua 18/12").
 */
export function formatQuickDateChip(dueDate: string, now: Date = new Date()): string {
  const todayKey = toDateKey(now);
  const tomorrowKey = toDateKey(addDays(now, 1));
  const yesterdayKey = toDateKey(addDays(now, -1));

  if (dueDate === todayKey) return 'Hoje';
  if (dueDate === tomorrowKey) return 'Amanhã';
  if (dueDate === yesterdayKey) return 'Ontem';

  const dt = parseDateKey(dueDate);
  const dayName = DAYS_SHORT[dt.getDay()];
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return dt.getFullYear() === now.getFullYear()
    ? `${dayName} ${dd}/${mm}`
    : `${dayName} ${dd}/${mm}/${dt.getFullYear()}`;
}
