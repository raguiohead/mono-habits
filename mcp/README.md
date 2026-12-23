# MONO // HABITS — Assistente de IA (MCP)

Este guia ensina a conectar o seu assistente de IA (como o **Claude Desktop** ou o **Claude Code**) ao **MONO // HABITS**, para consultar e atualizar os **seus próprios** hábitos, tarefas e metas usando a sua conta Google.

> **Importante:** o pacote **ainda não está publicado no npm**. Portanto, não use comandos `npx mono-habits-mcp`. Tudo abaixo funciona **hoje**, rodando direto a partir da pasta `mcp/` deste repositório no seu computador.

---

## Como funciona (em poucas palavras)

- O servidor roda **no seu computador** — não existe servidor intermediário.
- Você entra com a **sua própria conta Google**, a mesma que usa no MONO // HABITS.
- Ele conversa direto com o banco de dados na nuvem seguindo as mesmas regras de segurança do aplicativo (`firestore.rules`). Ninguém vê os dados de outra pessoa.
- Não existe chave de administrador (Admin SDK) nem conta de serviço.

---

## O que você vai precisar antes de começar

1. **Node.js 24.12 ou mais recente** instalado no computador.
   - Para conferir, abra o terminal e digite: `node -v`.
   - Se aparecer um número menor que `v24.12.0` (ou erro), baixe a versão mais recente em [nodejs.org](https://nodejs.org/).
2. **Uma cópia deste repositório** no seu computador (por exemplo, em `~/mono-habits`).
3. **Sua conta Google já conectada ao MONO // HABITS** (para que os seus dados estejam sincronizados na nuvem).
4. **O segredo do cliente OAuth (`MONO_HABITS_OAUTH_CLIENT_SECRET`)**: enquanto o login sem configuração extra não fica pronto, você precisa desse código, fornecido por quem administra o projeto (ou criado no seu próprio projeto Google Cloud). O identificador do cliente (`Client ID`) já vem preenchido.

---

## Passo 1: Instalar e preparar o servidor

Abra o terminal e entre na pasta `mcp/` do repositório:

```bash
cd /caminho/para/mono-habits/mcp
npm ci
npm run build
```

Substitua `/caminho/para/mono-habits` pelo local real onde você salvou o projeto.

Se tudo der certo, vai existir um arquivo `dist/cli.js` dentro de `mcp/`. Você só precisa repetir este passo quando atualizar o código do repositório.

---

## Passo 2: Entrar com a sua conta Google

No terminal, ainda dentro da pasta `mcp/`, defina a variável com o segredo do cliente OAuth e rode o login:

**Linux / macOS:**
```bash
export MONO_HABITS_OAUTH_CLIENT_SECRET="SEU_CLIENT_SECRET"
node dist/cli.js login
```

**Windows (PowerShell):**
```powershell
$env:MONO_HABITS_OAUTH_CLIENT_SECRET="SEU_CLIENT_SECRET"
node dist/cli.js login
```

O que vai acontecer:
1. O seu navegador vai abrir na tela de login do Google.
2. Escolha a **mesma conta Google** que você usa no MONO // HABITS e autorize o acesso.
3. Volte ao terminal — ele vai confirmar que o login funcionou.

Onde o acesso fica salvo no seu computador (com permissão restrita ao seu usuário):
- **Linux:** `~/.config/mono-habits-mcp/credentials.json` (ou `$XDG_CONFIG_HOME/mono-habits-mcp/credentials.json`)
- **macOS:** `~/Library/Application Support/mono-habits-mcp/credentials.json`
- **Windows:** `%APPDATA%\mono-habits-mcp\credentials.json`

Para conferir qual conta está conectada (sem mostrar nenhum token ou senha):

```bash
node dist/cli.js whoami
```

> A cada uso o servidor renova o acesso automaticamente. Se você trocar sua senha ou revogar a permissão no Google, basta rodar `node dist/cli.js login` de novo.

---

## Passo 3: Conectar no seu assistente de IA

Em todos os exemplos abaixo, troque `/CAMINHO/ABSOLUTO/PARA/mono-habits/mcp/dist/cli.js` pelo caminho completo do arquivo no seu computador (no Linux/macOS, você pode descobrir rodando `pwd` dentro de `mcp/`).

### Claude Desktop

1. Abra o arquivo de configuração do Claude Desktop:
   - **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
   - **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
   - **Linux:** `~/.config/Claude/claude_desktop_config.json`
2. Adicione o bloco `mono-habits` dentro de `mcpServers`:

```json
{
  "mcpServers": {
    "mono-habits": {
      "command": "node",
      "args": ["/CAMINHO/ABSOLUTO/PARA/mono-habits/mcp/dist/cli.js"],
      "env": {
        "MONO_HABITS_OAUTH_CLIENT_SECRET": "SEU_CLIENT_SECRET",
        "MONO_HABITS_MCP_SHOW_HIDDEN": "0"
      }
    }
  }
}
```

3. Salve o arquivo e **feche e abra o Claude Desktop** novamente.

### Claude Code

No terminal, rode (substituindo o caminho e o segredo):

```bash
claude mcp add mono-habits \
  -e MONO_HABITS_OAUTH_CLIENT_SECRET="SEU_CLIENT_SECRET" \
  -- node /CAMINHO/ABSOLUTO/PARA/mono-habits/mcp/dist/cli.js
```

Para conferir se foi registrado:

```bash
claude mcp list
```

### Mostrar hábitos ocultos (opcional)

Por padrão, hábitos marcados com o ícone de olho fechado (`hideTitle`) — e as **metas ligadas a eles** — aparecem mascarados como `"Hábito oculto"` ou `"Meta oculta"`.

Se você quiser que o seu assistente veja os títulos reais:
- No **Claude Desktop**, mude `"MONO_HABITS_MCP_SHOW_HIDDEN"` para `"1"`.
- No **Claude Code**, acrescente `--show-hidden` no final do comando: `node /CAMINHO/.../dist/cli.js --show-hidden`.

---

## Passo 4: Exemplos do que você pode pedir

Depois de conectado, converse normalmente com o assistente:

- *"O que eu tenho para fazer hoje?"*
- *"Marque meu hábito de água como concluído."*
- *"Some 2 copos de água no meu progresso de hoje."*
- *"Crie um hábito de ler 20 minutos todo dia de manhã."*
- *"Adicione uma tarefa: ligar para o banco amanhã 19h 2p."*
- *"Replaneje minhas tarefas atrasadas para hoje."*
- *"Como está meu Monólito nos últimos 30 dias?"*
- *"Liste minhas metas ativas e diga quais estão atrasadas no ritmo."*
- *"Crie uma meta manual de ler 12 livros neste ano."*
- *"Atualize minha meta de livros para 5 concluídos."*
- *"Marque minha intenção de trocar de emprego como alcançada."*
- *"Arquive minha meta antiga de corrida."*

---

## Como desconectar e apagar suas credenciais

1. No terminal, dentro da pasta `mcp/`, rode:
   ```bash
   node dist/cli.js logout
   ```
   Isso apaga o arquivo `credentials.json` do seu computador.
2. (Recomendado) Para revogar também a permissão na sua conta Google:
   - Acesse <https://myaccount.google.com/permissions>
   - Procure por **mono-habits MCP** (ou o nome do cliente OAuth)
   - Clique em **Remover acesso**.
3. Se quiser remover o servidor do assistente:
   - **Claude Code:** `claude mcp remove mono-habits`
   - **Claude Desktop:** apague o bloco `"mono-habits"` do `claude_desktop_config.json` e reinicie o app.

---

## O que o assistente pode fazer (27 ferramentas)

### Leitura
| Ferramenta | Descrição |
| --- | --- |
| `get_today` | Hábitos do dia por período, progresso (`x de y`, `%`), tarefas de hoje e avisos de replanejamento. |
| `list_habits` | Lista hábitos ativos/arquivados com tipo (`build`/`avoid`), frequência, período, meta, lembrete e ofensivas. |
| `get_habit` | Detalhes de um hábito e histórico dos últimos N dias. |
| `list_habit_icons` | Lista as 16 chaves e rótulos de ícones aceitos em `create_habit`. |
| `get_stats` | Estatísticas para 7, 15, 30, 90 ou 365 dias e estado do Monólito. |
| `list_tasks` | Lista tarefas pendentes, concluídas ou todas, com filtro por data ou intervalo. |
| `list_pomo_sessions` | Sessões de Pomodoro no intervalo + resumo. |
| `list_goals` | Lista metas com progresso, percentual, ritmo, prazo restante e grupo (`active`, `done`, `ended`, `archived`). |
| `get_goal` | Detalhes de uma meta específica com progresso, ritmo e prazo calculados. |

### Escrita
| Ferramenta | Descrição |
| --- | --- |
| `create_habit` | Cria um novo hábito. |
| `check_in_habit` | Marca um hábito como feito (padrão: hoje). Respeita bloqueio de meta Pomo e completa meta de quantidade. |
| `uncheck_habit` | Desmarca um hábito (padrão: hoje). |
| `set_habit_progress` | Define o progresso absoluto (quantidade ou minutos) de hoje ou de outra data. |
| `add_habit_progress` | Soma (ou reduz) o progresso usando o passo padrão do hábito se `delta` não for informado. |
| `log_slip` | Registra um escorregão em um hábito "Evitar". |
| `undo_slip` | Remove um escorregão de um hábito "Evitar". |
| `create_task` | Cria tarefa com `quick_text` (ex.: `"ligar para o banco amanhã 19h 2p"`) ou campos estruturados. |
| `update_task` | Atualiza título, notas, data, hora ou pomos estimados. |
| `complete_task` | Marca tarefa como concluída. |
| `reopen_task` | Reabre tarefa concluída. |
| `delete_task` | Exclui tarefa com **tombstone** (`deleted: true`, `updatedAt`) para sincronizar com o Google Tasks. |
| `replan_tasks` | Move tarefas atrasadas para hoje, amanhã ou sem data e aplica dias de graça opcionais. |
| `create_goal` | Cria meta (`manual`, `habit-days`, `habit-amount` ou `intention`), validando o hábito ligado. |
| `update_goal` | Atualiza título, nota, tipo, hábito ligado, alvo, unidade, cadência ou datas (mantém `createdAt`). |
| `set_goal_progress` | Atualiza progresso de meta manual (`current`) ou marca/reabre intenção/manual (`done`). |
| `archive_goal` | Arquiva uma meta (`archived: true`). |
| `restore_goal` | Restaura uma meta arquivada. |

---

## Limitações atuais

- **Não está publicado no npm:** por enquanto exige Node.js 24.12+, o código deste repositório e rodar `npm ci && npm run build`.
- **Login ainda pede variável de ambiente:** é preciso definir `MONO_HABITS_OAUTH_CLIENT_SECRET` até que o fluxo sem configuração extra seja definido.
- **Sem exclusão permanente de metas nem de hábitos:** metas só podem ser arquivadas ou restauradas pelo MCP. Para apagar definitivamente, use o aplicativo.
- **Sem edição/arquivamento de hábitos** pelo MCP nesta versão.
- **Sem alteração de configurações da conta** (tema, modo discreto global, integrações etc.).
- **Privacidade do provedor de IA:** depois que os dados são devolvidos ao assistente que você escolheu (Claude Desktop, Claude Code etc.), o tratamento deles segue a política de privacidade desse provedor.

---

## Solução de problemas

- **`Nenhuma conta conectada`**: rode `node dist/cli.js login` dentro da pasta `mcp/`.
- **`Cliente OAuth não configurado` ou `client_secret is missing`**: confira se `MONO_HABITS_OAUTH_CLIENT_SECRET` está definida no terminal (ou no campo `env` do Claude Desktop / Claude Code).
- **`Sessão Google expirada ou revogada`**: rode `node dist/cli.js login` novamente.
- **`Google não retornou refresh_token`**: remova o acesso em <https://myaccount.google.com/permissions> e rode `login` outra vez.
- **`auth/permission-denied-on-the-service` no login**: não defina `MONO_HABITS_FIREBASE_API_KEY` com a chave do site; use a chave padrão do pacote.
- **Permissão negada ao gravar no Firestore**: confirme com `node dist/cli.js whoami` se você entrou na mesma conta do aplicativo.
- **Metas com `habit-amount` recusadas**: esse tipo só aceita hábitos que tenham meta numérica (`amountGoal`). Para hábitos comuns, use `habit-days`.
- **Erro de data/fuso**: peça ao assistente para informar `timeZone` (ex.: `"America/Sao_Paulo"`) ou `today` (`"YYYY-MM-DD"`).

---

## Notas para quem mantém o projeto

- **Cliente OAuth:** `mono-habits MCP (desktop)`, tipo "App para computador", no projeto Google Cloud `mono-habits`.
- **Chave de API:** `mono-habits MCP`, sem restrição de aplicativo e limitada às APIs Identity Toolkit, Token Service e Cloud Firestore.
- **Não colocar o segredo do cliente OAuth no código nem publicar no npm sem decidir a estratégia de distribuição e segurança.**
- **Verificações locais (dentro de `mcp/`):** `npm run lint`, `npm test`, `npm run build` e `npm run test:emulator`.
