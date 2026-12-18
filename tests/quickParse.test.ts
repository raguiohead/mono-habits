import { describe, it, expect } from 'vitest';
import { formatQuickDateChip, parseQuickTask } from '../src/lib/quickParse';

// Referência fixa: Segunda-feira, 14 de dezembro de 2026, às 10:00
const NOW = new Date(2026, 11, 14, 10, 0, 0);

interface ParseCase {
  label: string;
  input: string;
  now?: Date;
  expected: {
    title: string;
    dueDate?: string;
    dueTime?: string;
    estimatedPomos?: number;
  };
}

const REAL_PHRASES: ParseCase[] = [
  {
    label: '1. frase exemplo principal da spec',
    input: 'estudar Tera amanhã 19h',
    expected: { title: 'estudar Tera', dueDate: '2026-12-15', dueTime: '19:00' }
  },
  {
    label: '2. sem acento + hora curta + pomos',
    input: 'revisar slides amanha 9h 2 pomos',
    expected: { title: 'revisar slides', dueDate: '2026-12-15', dueTime: '09:00', estimatedPomos: 2 }
  },
  {
    label: '3. hoje com hora e minutos usando h',
    input: 'ligar para o médico hoje 14h30',
    expected: { title: 'ligar para o médico', dueDate: '2026-12-14', dueTime: '14:30' }
  },
  {
    label: '4. depois de amanhã sem acento e HH:MM',
    input: 'entregar relatorio depois de amanha 18:45',
    expected: { title: 'entregar relatorio', dueDate: '2026-12-16', dueTime: '18:45' }
  },
  {
    label: '5. depois de amanhã com acento e preposição',
    input: 'enviar proposta para depois de amanhã',
    expected: { title: 'enviar proposta', dueDate: '2026-12-16' }
  },
  {
    label: '6. dia da semana na mesma semana (quarta)',
    input: 'dentista quarta 15h',
    expected: { title: 'dentista', dueDate: '2026-12-16', dueTime: '15:00' }
  },
  {
    label: '7. dia da semana com -feira e preposição',
    input: 'reunião de alinhamento na sexta-feira 11:00',
    expected: { title: 'reunião de alinhamento', dueDate: '2026-12-18', dueTime: '11:00' }
  },
  {
    label: '8. dia da semana igual ao de hoje cai na próxima semana (segunda)',
    input: 'planejar sprint segunda',
    expected: { title: 'planejar sprint', dueDate: '2026-12-21' }
  },
  {
    label: '9. segunda que vem soma uma semana à próxima ocorrência',
    input: 'revisão trimestral segunda que vem 10h',
    expected: { title: 'revisão trimestral', dueDate: '2026-12-28', dueTime: '10:00' }
  },
  {
    label: '10. sexta que vem (de segunda 14/12 -> sexta 18/12 + 7 = 25/12)',
    input: 'almoço em família sexta que vem meio-dia',
    expected: { title: 'almoço em família', dueDate: '2026-12-25', dueTime: '12:00' }
  },
  {
    label: '11. terça sem acento e com -feira',
    input: 'treino de perna terca-feira as 7',
    expected: { title: 'treino de perna', dueDate: '2026-12-15', dueTime: '07:00' }
  },
  {
    label: '12. sábado sem acento com preposição no',
    input: 'arrumar estante no sabado 3p',
    expected: { title: 'arrumar estante', dueDate: '2026-12-19', estimatedPomos: 3 }
  },
  {
    label: '13. domingo com caixa alta mista',
    input: 'Preparar Marmitas DOMINGO 17H30',
    expected: { title: 'Preparar Marmitas', dueDate: '2026-12-20', dueTime: '17:30' }
  },
  {
    label: '14. data dd/mm ainda neste ano',
    input: 'fechar fatura dia 20/12',
    expected: { title: 'fechar fatura', dueDate: '2026-12-20' }
  },
  {
    label: '15. data dd/mm já passada neste ano avança para o próximo ano',
    input: 'pagar IPVA 15/01 1p',
    expected: { title: 'pagar IPVA', dueDate: '2027-01-15', estimatedPomos: 1 }
  },
  {
    label: '16. data completa dd/mm/aaaa',
    input: 'renovar passaporte 03/03/2027 09:00',
    expected: { title: 'renovar passaporte', dueDate: '2027-03-03', dueTime: '09:00' }
  },
  {
    label: '17. só hora ainda não passada hoje (19h às 10h) -> hoje',
    input: 'correr no parque 19h',
    expected: { title: 'correr no parque', dueDate: '2026-12-14', dueTime: '19:00' }
  },
  {
    label: '18. só hora já passada hoje (às 7 às 10h) -> amanhã',
    input: 'tomar vitamina às 7',
    expected: { title: 'tomar vitamina', dueDate: '2026-12-15', dueTime: '07:00' }
  },
  {
    label: '19. só hora exatamente igual ao minuto atual -> amanhã',
    input: 'daily do time 10:00',
    expected: { title: 'daily do time', dueDate: '2026-12-15', dueTime: '10:00' }
  },
  {
    label: '20. às 12 vira 12:00 (ainda não passou às 10h -> hoje)',
    input: 'almoçar com Ana às 12',
    expected: { title: 'almoçar com Ana', dueDate: '2026-12-14', dueTime: '12:00' }
  },
  {
    label: '21. às 19 sem h (13-23 -> tarde/noite)',
    input: 'aula de inglês as 19',
    expected: { title: 'aula de inglês', dueDate: '2026-12-14', dueTime: '19:00' }
  },
  {
    label: '22. meio-dia com preposição ao',
    input: 'buscar encomenda ao meio-dia',
    expected: { title: 'buscar encomenda', dueDate: '2026-12-14', dueTime: '12:00' }
  },
  {
    label: '23. meia-noite (00:00 já passou às 10h -> amanhã)',
    input: 'rodar backup à meia-noite',
    expected: { title: 'rodar backup', dueDate: '2026-12-15', dueTime: '00:00' }
  },
  {
    label: '24. apenas estimativa de pomos com sufixo curto',
    input: 'refatorar testes unitários 4p',
    expected: { title: 'refatorar testes unitários', estimatedPomos: 4 }
  },
  {
    label: '25. apenas estimativa de 1 pomo no singular',
    input: 'responder e-mails pendentes 1 pomo',
    expected: { title: 'responder e-mails pendentes', estimatedPomos: 1 }
  },
  {
    label: '26. frase sem data, hora ou pomos mantém título intacto',
    input: 'Comprar café em grãos na cafeteria da esquina',
    expected: { title: 'Comprar café em grãos na cafeteria da esquina' }
  },
  {
    label: '27. não confunde resolução 1080p com pomos',
    input: 'exportar vídeo da apresentação em 1080p',
    expected: { title: 'exportar vídeo da apresentação em 1080p' }
  },
  {
    label: '28. data inválida 31/02 é ignorada e mantém texto intacto',
    input: 'verificar calendário 31/02',
    expected: { title: 'verificar calendário 31/02' }
  },
  {
    label: '29. frase que só tem data e hora não deixa título vazio (mantém original e não reconhece)',
    input: 'amanhã 19h',
    expected: { title: 'amanhã 19h' }
  },
  {
    label: '30. data no início da frase + pomos no final',
    input: 'Amanhã revisar arquitetura do backend 3 pomos',
    expected: { title: 'revisar arquitetura do backend', dueDate: '2026-12-15', estimatedPomos: 3 }
  },
  {
    label: '31. palavra terminando em "as" antes de hora não é mutilada',
    input: 'organizar notas 19h',
    expected: { title: 'organizar notas', dueDate: '2026-12-14', dueTime: '19:00' }
  },
  {
    label: '32. palavra terminando em "dia" antes de dd/mm não é mutilada',
    input: 'renovar academia 20/12',
    expected: { title: 'renovar academia', dueDate: '2026-12-20' }
  },
  {
    label: '33. artigo "as" seguido de substantivo não vira horário',
    input: 'revisar as 2 provas',
    expected: { title: 'revisar as 2 provas' }
  },
  {
    label: '34. artigo "as" com data na frase reconhece só a data',
    input: 'imprimir as 3 cópias amanhã',
    expected: { title: 'imprimir as 3 cópias', dueDate: '2026-12-15' }
  },
  {
    label: '35. "às 7" no fim do texto vira 07:00 (já passou às 10h -> amanhã)',
    input: 'ligar pro banco às 7',
    expected: { title: 'ligar pro banco', dueDate: '2026-12-15', dueTime: '07:00' }
  },
  {
    label: '36. "às 8 da noite" soma 12 e remove "da noite" do título',
    input: 'jantar às 8 da noite',
    expected: { title: 'jantar', dueDate: '2026-12-14', dueTime: '20:00' }
  },
  {
    label: '37. "as 10 horas" reconhece 10:00 e remove "horas" do título',
    input: 'reunião as 10 horas',
    expected: { title: 'reunião', dueDate: '2026-12-15', dueTime: '10:00' }
  },
  {
    label: '38. "às 3 da tarde" soma 12 e vira 15:00',
    input: 'dentista às 3 da tarde',
    expected: { title: 'dentista', dueDate: '2026-12-14', dueTime: '15:00' }
  },
  {
    label: '39. "às 7" seguido de pontuação é reconhecido',
    input: 'ligar pro banco às 7, confirmar boleto',
    expected: { title: 'ligar pro banco, confirmar boleto', dueDate: '2026-12-15', dueTime: '07:00' }
  }
];

describe('parseQuickTask (src/lib/quickParse.ts)', () => {
  it.each(REAL_PHRASES)('$label: "$input"', ({ input, now = NOW, expected }) => {
    const result = parseQuickTask(input, now);
    expect(result.title).toBe(expected.title);
    expect(result.dueDate).toBe(expected.dueDate);
    expect(result.dueTime).toBe(expected.dueTime);
    expect(result.estimatedPomos).toBe(expected.estimatedPomos);
  });

  it('retorna os trechos reconhecidos em matches com o kind correto', () => {
    const result = parseQuickTask('estudar Tera amanhã 19h 2 pomos', NOW);
    expect(result.matches).toEqual([
      { text: 'amanhã', kind: 'date' },
      { text: '19h', kind: 'time' },
      { text: '2 pomos', kind: 'pomos' }
    ]);
  });

  it('permite descartar reconhecimentos individuais via options.ignore', () => {
    const withoutTime = parseQuickTask('estudar Tera amanhã 19h 2p', NOW, { ignore: ['time'] });
    expect(withoutTime.title).toBe('estudar Tera 19h');
    expect(withoutTime.dueDate).toBe('2026-12-15');
    expect(withoutTime.dueTime).toBeUndefined();
    expect(withoutTime.estimatedPomos).toBe(2);

    const withoutPomos = parseQuickTask('estudar Tera amanhã 19h 2p', NOW, { ignore: ['pomos'] });
    expect(withoutPomos.title).toBe('estudar Tera 2p');
    expect(withoutPomos.dueDate).toBe('2026-12-15');
    expect(withoutPomos.dueTime).toBe('19:00');
    expect(withoutPomos.estimatedPomos).toBeUndefined();

    // Descartar 'date' também descarta 'dueTime' (dueTime só existe com dueDate)
    const withoutDate = parseQuickTask('estudar Tera amanhã 19h', NOW, { ignore: ['date'] });
    expect(withoutDate.title).toBe('estudar Tera amanhã 19h');
    expect(withoutDate.dueDate).toBeUndefined();
    expect(withoutDate.dueTime).toBeUndefined();
  });

  it('lida com texto vazio ou só espaços', () => {
    expect(parseQuickTask('   ', NOW)).toEqual({ title: '', matches: [] });
  });

  it('formata rótulo de chip de data amigável (formatQuickDateChip)', () => {
    expect(formatQuickDateChip('2026-12-14', NOW)).toBe('Hoje');
    expect(formatQuickDateChip('2026-12-15', NOW)).toBe('Amanhã');
    expect(formatQuickDateChip('2026-12-13', NOW)).toBe('Ontem');
    expect(formatQuickDateChip('2026-12-18', NOW)).toBe('Sex 18/12');
    expect(formatQuickDateChip('2027-01-05', NOW)).toBe('Ter 05/01/2027');
  });
});
