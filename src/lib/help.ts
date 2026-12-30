export type HelpCategory = 'habitos' | 'pomo' | 'conta';

export const HELP_CATEGORIES: { id: HelpCategory; label: string }[] = [
  { id: 'habitos', label: 'Hábitos' },
  { id: 'pomo', label: 'Pomo' },
  { id: 'conta', label: 'Conta' }
];

export interface FaqItem {
  id: string;
  category: HelpCategory;
  question: string;
  answer: string;
}

export interface GlossaryItem {
  term: string;
  definition: string;
}

export const FAQ: FaqItem[] = [
  {
    id: 'detalhes-habito',
    category: 'habitos',
    question: 'Como ver os detalhes ou editar um hábito?',
    answer:
      'Toque no cartão do hábito no Foco, na visão Dia ou na aba Hábitos para abrir o resumo com ofensiva, marcos, agenda e ações de editar, ocultar, arquivar ou excluir. Para marcar o dia rápido, toque direto no quadrado ao lado do nome.'
  },
  {
    id: 'ofensiva',
    category: 'habitos',
    question: 'Como funciona a ofensiva?',
    answer:
      'É a quantidade de dias seguidos em que você concluiu o hábito. Dias em que o hábito não está na agenda não quebram nem somam, e o dia de hoje ainda pendente não quebra a sequência. A "melhor" guarda o seu recorde, mesmo depois de a ofensiva cair.'
  },
  {
    id: 'dia-de-graca',
    category: 'habitos',
    question: 'O que é o dia de graça?',
    answer:
      'Perdoa um dia sem quebrar a ofensiva. Ele não conta como concluído: só impede que a sequência volte a zero. Cada hábito tem um limite por mês, que você muda em Configurações > Hábitos e ofensiva (0, 1 ou 2).'
  },
  {
    id: 'meta-semanal',
    category: 'habitos',
    question: 'Como criar um hábito "3x por semana"?',
    answer:
      'Ao criar ou editar o hábito, escolha "Meta semanal" em vez de dias fixos. A semana vai de segunda a domingo e a ofensiva passa a contar semanas cumpridas. Mudar a meta vale a partir da próxima semana.'
  },
  {
    id: 'metas-longo-prazo',
    category: 'habitos',
    question: 'Como funcionam as Metas de longo prazo?',
    answer:
      'Na aba Hábitos, toque em Metas para criar objetivos com prazo (como 12 livros no ano ou 150 min por semana). Há 4 tipos: "Eu conto" (botões − e +), "Contar dias do hábito", "Somar quantidade do hábito" e "Só uma intenção" (sem número). As metas ligadas a hábitos atualizam sozinhas.'
  },
  {
    id: 'metas-excluir-habito',
    category: 'habitos',
    question: 'O que acontece com uma meta se eu arquivar ou excluir o hábito ligado?',
    answer:
      'Se o hábito for arquivado, a meta mantém o vínculo e o histórico. Se for excluído, a meta não some: ela continua com o título e o prazo, mostra que o hábito foi removido e permite editar para escolher outro hábito.'
  },
  {
    id: 'metas-ritmo',
    category: 'habitos',
    question: 'O que significa "No ritmo" ou "Atrás do ritmo" em uma meta?',
    answer:
      'Para metas acumuladas no período total, comparamos o seu progresso com o tempo que já passou entre a data de início e o fim. É apenas uma referência gentil para você saber como está indo, sem perder nada se precisar ajustar o passo.'
  },
  {
    id: 'evitar',
    category: 'habitos',
    question: 'Como funcionam os hábitos a evitar?',
    answer:
      'A lógica é invertida: o dia começa como "feito" e você só registra quando escorrega, com o botão "Escorreguei". A ofensiva conta os dias limpos. Se escorregar, amanhã recomeça.'
  },
  {
    id: 'periodos',
    category: 'habitos',
    question: 'Posso organizar os hábitos por manhã, tarde e noite?',
    answer:
      'Sim. No cadastro do hábito escolha o período. Quando algum hábito tem período, o Foco agrupa por manhã, tarde e noite e destaca o período atual.'
  },
  {
    id: 'discreto',
    category: 'habitos',
    question: 'Como esconder o nome de um hábito?',
    answer:
      'Toque no ícone de olho no cartão do hábito, ou ative "Modo Discreto" ao editá-lo. O nome fica oculto na tela e nas notificações, e só o ícone e a categoria aparecem. Para ocultar todos de uma vez, use o botão de olho no topo ou ligue o Modo discreto em Configurações > Privacidade e bloqueio (ele também pode ser automático por horário, como das 22:00 às 07:00).'
  },
  {
    id: 'destaque',
    category: 'habitos',
    question: 'Para que serve "Destacar (fixar no topo)"?',
    answer:
      'Até 2 hábitos podem ficar fixados no topo do Foco, com um alfinete. Em Configurações > Aparência e acessibilidade você escolhe entre os layouts Lista, Bento (grade, com os destacados em largura total) e Capas (galeria).'
  },
  {
    id: 'marcos',
    category: 'habitos',
    question: 'O que são os números 7, 30, 100 e 365?',
    answer:
      'São marcos da sua melhor ofensiva. O maior que você já atingiu aparece no cartão do hábito, e a aba Hábitos mostra todos, preenchidos quando atingidos. Ao alcançar um novo, você recebe um aviso discreto.'
  },
  {
    id: 'pomo-como',
    category: 'pomo',
    question: 'Como funciona o Pomo?',
    answer:
      'É um temporizador de foco com pausas curtas e longas, em ciclos. Você ajusta os tempos, e cada sessão concluída fica registrada no histórico e nas suas estatísticas.'
  },
  {
    id: 'pomo-meta',
    category: 'pomo',
    question: 'O que é a meta do Pomo em um hábito?',
    answer:
      'O hábito só pode ser marcado depois que você cumprir o tempo ou o número de sessões definidos, feitos no Pomo vinculado a ele. Enquanto isso, o cartão mostra o progresso e o checkbox fica bloqueado.'
  },
  {
    id: 'pomo-tarefas',
    category: 'pomo',
    question: 'Como funcionam as tarefas no Pomo?',
    answer:
      'Você pode cadastrar tarefas pontuais com estimativa de pomos e vinculá-las ao foco. Ao concluir as sessões planejadas, o app pergunta se a tarefa foi finalizada ou se você prefere adicionar mais pomos de foco. A sincronização com o Google Tasks está em beta (recurso em teste): durante a conexão, o Google pode exibir um aviso de app não verificado porque o processo de verificação OAuth do Google ainda está em andamento; isso deixa de aparecer assim que a verificação for concluída.'
  },
  {
    id: 'quantidade',
    category: 'habitos',
    question: 'Dá para ter meta de quantidade ou de tempo?',
    answer:
      'Sim. Ao criar ou editar um hábito, em "Tipo de meta", escolha Quantidade (por exemplo, 8 copos) ou Tempo (por exemplo, 30 min). No Foco, use os botões − e + ou toque no número para digitar. O hábito conta como concluído quando o progresso do dia atinge a meta.'
  },
  {
    id: 'lembrete-habito',
    category: 'habitos',
    question: 'Posso ter um lembrete para cada hábito?',
    answer:
      'Sim. Ao criar ou editar um hábito, ligue "Lembrar neste horário" e escolha a hora. O aviso chega nos dias em que o hábito está previsto. Com o PIN ou o Modo discreto ligados, ele mostra só "Hora de um hábito", sem o nome. No Android, o sistema pode atrasar o aviso em alguns minutos para economizar bateria.'
  },
  {
    id: 'monolito',
    category: 'habitos',
    question: 'O que é o Monólito?',
    answer:
      'É uma peça que cresce uma camada a cada tantos check-ins que você acumula, e nunca perde camadas. A nitidez mostra como foram os últimos 7 dias: quanto mais você cumpre, mais nítido ele fica. Aparece no Foco, no Grafo e nos cartões de compartilhar.'
  },
  {
    id: 'replanejar',
    category: 'habitos',
    question: 'O que é o aviso "Replanejar" no Foco?',
    answer:
      'Aparece quando há tarefas atrasadas, um hábito perdido ontem que ainda pode usar um dia de graça, ou, a partir das 20h, tarefas de hoje ainda abertas. Em "Replanejar" você escolhe para cada tarefa Hoje, Amanhã ou Sem data, e liga o dia de graça só se quiser. Logo depois de aplicar, dá para desfazer pelo aviso na parte de baixo da tela.'
  },
  {
    id: 'linha-do-tempo',
    category: 'habitos',
    question: 'O que é a visão Dia no Foco?',
    answer:
      'É uma linha do tempo com os hábitos que têm lembrete, as tarefas com horário e, se você conectar, os eventos do Google Agenda (somente leitura, em beta). Para conectar a agenda, vá em Configurações > Integrações.'
  },
  {
    id: 'widget',
    category: 'habitos',
    question: 'Tem widget para a tela inicial?',
    answer:
      'No Android, sim. Segure na tela inicial, toque em Widgets e escolha "MONO // HABITS · Hoje". Ele mostra o progresso do dia e permite marcar um hábito como feito sem abrir o app (para desmarcar, use o app). Com o PIN ou o Modo discreto ligados, ele mostra só o progresso, sem a lista.'
  },
  {
    id: 'captura-rapida',
    category: 'pomo',
    question: 'Como criar uma tarefa rápido?',
    answer:
      'No celular, toque no + da barra inferior e escolha Tarefa, ou segure o ícone do app no Android e toque em "Nova tarefa". No computador, clique em "Novo hábito ou tarefa" na barra lateral ou pressione N. Escreva do jeito que falaria: "ligar para o banco amanhã 19h 2p" vira uma tarefa para amanhã às 19:00 com 2 pomos. O app entende hoje, amanhã, dias da semana, datas (18/12) e horários (19h, às 7).'
  },
  {
    id: 'conta-precisa',
    category: 'conta',
    question: 'Preciso de conta para usar?',
    answer:
      'Não. Tudo funciona no seu aparelho, sem conta. Conectar o Google é opcional e serve para fazer backup e sincronizar entre dispositivos.'
  },
  {
    id: 'agente-ia-mcp',
    category: 'conta',
    question: 'Posso conectar um agente de IA ao app?',
    answer:
      'Sim. O pacote mono-habits-mcp é um servidor MCP local (stdio) que permite ao seu agente de IA (Claude Code, Claude Desktop, Cursor etc.) ler e gerenciar seus hábitos e tarefas usando a sua própria conta Google e respeitando as regras do Firestore. Títulos marcados como ocultos continuam mascarados por padrão. Veja o guia de configuração em https://github.com/raguiohead/mono-habits/blob/main/mcp/README.md.'
  },
  {
    id: 'lembrete',
    category: 'conta',
    question: 'Como funcionam os lembretes?',
    answer:
      'O lembrete diário é local, sem servidor, e não mostra nomes de hábitos. Cada hábito também pode ter o seu lembrete (veja "Posso ter um lembrete para cada hábito?"). No app Android, os lembretes e o fim do Pomo são agendados no sistema e funcionam mesmo com o app fechado; na web, disparam enquanto o app está aberto ou instalado. Ative em Configurações > Notificações.'
  },
  {
    id: 'estatisticas',
    category: 'conta',
    question: 'O app coleta estatísticas ou envia avisos por push?',
    answer:
      'Só se você ligar, em Configurações > Privacidade e bloqueio e > Notificações: "Estatísticas de uso anônimas" (contagens como a aba aberta, sem nomes de hábitos, notas ou dados da conta) e "Novidades do app (push)". Os dois começam desligados e podem ser desligados quando quiser.'
  },
  {
    id: 'dados',
    category: 'conta',
    question: 'Como exporto ou apago meus dados?',
    answer:
      'Em Configurações > Dados você exporta tudo em um arquivo, apaga os dados deste aparelho ou exclui a conta e os dados da nuvem.'
  },
  {
    id: 'bloqueio',
    category: 'conta',
    question: 'Posso proteger o app com PIN ou biometria?',
    answer:
      'Sim, em Configurações > Privacidade e bloqueio. O bloqueio é local ao aparelho: se esquecer o PIN, apagar os dados deste aparelho remove o bloqueio.'
  },
  {
    id: 'atualizar-android',
    category: 'conta',
    question: 'Como atualizo o app no Android?',
    answer:
      'Quando sair uma nova versão, o app mostra um aviso ao abrir (ou toque em "Verificar atualizações" em Configurações > Ajuda e sobre). Toque em "Baixar" para baixar o arquivo APK pelo navegador, abra o arquivo concluído e toque em "Atualizar" ou "Instalar" (na primeira vez, permita instalar apps de fontes desconhecidas para o navegador). Como o app é instalado fora da Play Store, é normal o navegador avisar que o arquivo pode ser nocivo e o Play Protect sugerir uma análise: baixe somente pelo aviso do app e, se o Play Protect perguntar, escolha "Verificar app". Seus hábitos e dados ficam preservados no aparelho e na conta.'
  },
  {
    id: 'android-app-nao-instalado',
    category: 'conta',
    question: 'Apareceu "App não instalado" ao atualizar para a 1.2.0. E agora?',
    answer:
      'A versão 1.2.0 passou a usar uma nova assinatura, mais segura, então quem tinha a 1.1.0 ou anterior precisa desinstalar o app uma única vez antes de instalar a nova. Antes de desinstalar, entre com a Conta Google em Configurações > Conta para que seus hábitos fiquem salvos na nuvem: o que só existe no aparelho é apagado junto com o app. Depois de instalar a 1.2.0, entre com a mesma conta e tudo volta. As próximas atualizações instalam por cima normalmente.'
  }
];

export const GLOSSARY: GlossaryItem[] = [
  { term: 'Ofensiva', definition: 'Dias (ou semanas, nas metas semanais) seguidos de um hábito cumprido.' },
  { term: 'Melhor ofensiva', definition: 'O seu recorde de ofensiva para um hábito, mesmo que a atual tenha caído.' },
  { term: 'Dia de graça', definition: 'Perdoa um dia sem quebrar a ofensiva, com limite mensal por hábito.' },
  { term: 'Meta semanal', definition: 'Hábito de "X vezes por semana" (segunda a domingo), em vez de dias fixos.' },
  { term: 'Hábito a evitar', definition: 'Lógica invertida: o dia é "feito" até você registrar um escorregão.' },
  { term: 'Escorregão', definition: 'O registro de que você fez o que queria evitar naquele dia.' },
  { term: 'Marco', definition: 'Nível da melhor ofensiva: 7, 30, 100 e 365.' },
  { term: 'Modo Discreto', definition: 'Oculta o nome (e a descrição) dos hábitos: de um hábito, ou de todos, de forma manual ou automática por horário.' },
  { term: 'Destaque', definition: 'Hábito fixado no topo do Foco (até 2).' },
  { term: 'Meta do Pomo', definition: 'Tempo ou sessões de foco exigidos antes de poder marcar o hábito.' },
  { term: 'Monólito', definition: 'Peça que ganha camadas com os check-ins acumulados; a nitidez reflete os últimos 7 dias.' },
  { term: 'Meta de quantidade', definition: 'Hábito concluído ao atingir um número no dia (copos, páginas) ou um tempo em minutos.' },
  { term: 'Replanejar', definition: 'Levar tarefas atrasadas para hoje, amanhã ou sem data, e usar dias de graça se quiser.' },
  { term: 'Local-first', definition: 'Seus dados ficam primeiro no aparelho; a nuvem é opcional.' }
];

/** Minúsculas e sem acentos, para a busca tolerar "ofensiva" / "Ofênsiva" etc. */
export const normalizeText = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Filtra por categoria (null = todas) e por texto (todas as palavras precisam aparecer) */
export function filterFaq(items: FaqItem[], query: string, category: HelpCategory | null): FaqItem[] {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  return items.filter((it) => {
    if (category && it.category !== category) return false;
    if (words.length === 0) return true;
    const hay = normalizeText(`${it.question} ${it.answer}`);
    return words.every((w) => hay.includes(w));
  });
}

export function filterGlossary(items: GlossaryItem[], query: string): GlossaryItem[] {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((it) => {
    const hay = normalizeText(`${it.term} ${it.definition}`);
    return words.every((w) => hay.includes(w));
  });
}
