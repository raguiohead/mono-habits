# mono-habits-mcp

Servidor **MCP local (stdio)** para conectar o seu agente de IA (Claude Code, Claude Desktop, Cursor etc.) ao **MONO // HABITS**, lendo e gerenciando os **seus próprios** hábitos e tarefas com a sua própria conta Google.

- Sem servidor intermediário e sem Cloud Functions.
- Sem Firebase Admin SDK ou chaves de serviço: cada pessoa entra com a própria conta Google e todas as leituras/escritas passam pelas regras reais do Firestore (`firestore.rules`).
- Sem telemetria, sem logs de tokens.

---

## Requisitos

- **Node.js 24.12 ou superior** (exigência do Firebase 13)
- Conta Google conectada ao **MONO // HABITS** (os dados ficam sincronizados na nuvem)
- Variável de ambiente `MONO_HABITS_OAUTH_CLIENT_SECRET`, enquanto o secret padrão do cliente OAuth não estiver embutido no pacote (o client ID já está).

---

## 1. Login

No terminal, execute:

```bash
npx -y mono-habits-mcp login
```

O comando abre o navegador com o fluxo OAuth 2.0 loopback (`http://127.0.0.1:<porta>`), com PKCE (`S256`) e apenas os escopos mínimos `openid email profile`.

O refresh token fica salvo localmente (sem dependências nativas) com permissão `0600`:
- **Linux:** `~/.config/mono-habits-mcp/credentials.json` (ou `$XDG_CONFIG_HOME/mono-habits-mcp/credentials.json`)
- **macOS:** `~/Library/Application Support/mono-habits-mcp/credentials.json`
- **Windows:** `%APPDATA%\mono-habits-mcp\credentials.json`

Outros comandos úteis:

```bash
npx -y mono-habits-mcp whoami   # mostra a conta conectada (nunca imprime tokens)
npx -y mono-habits-mcp logout   # apaga o arquivo de credenciais local
```

> A cada execução o servidor renova o token automaticamente. Se a sessão for revogada ou expirar, as ferramentas retornam um erro claro pedindo para rodar `login` novamente.

---

## 2. Configuração no seu agente de IA

### Claude Code

```bash
claude mcp add mono-habits -- npx -y mono-habits-mcp
```

Para exibir títulos de hábitos marcados como ocultos (`hideTitle`), acrescente `--show-hidden`:

```bash
claude mcp add mono-habits -- npx -y mono-habits-mcp --show-hidden
```

### Claude Desktop

Adicione ao arquivo `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "mono-habits": {
      "command": "npx",
      "args": ["-y", "mono-habits-mcp"],
      "env": {
        "MONO_HABITS_MCP_SHOW_HIDDEN": "0"
      }
    }
  }
}
```

### Cursor e outros clientes MCP (stdio)

Use o mesmo comando `npx -y mono-habits-mcp` com transporte **stdio**. Se precisar passar as variáveis OAuth manualmente:

```json
{
  "mcpServers": {
    "mono-habits": {
      "command": "npx",
      "args": ["-y", "mono-habits-mcp"],
      "env": {
        "MONO_HABITS_OAUTH_CLIENT_ID": "SEU_CLIENT_ID.apps.googleusercontent.com",
        "MONO_HABITS_OAUTH_CLIENT_SECRET": "SEU_CLIENT_SECRET"
      }
    }
  }
}
```

---

## 3. Ferramentas disponíveis (20)

### Leitura
| Ferramenta | Descrição |
| --- | --- |
| `get_today` | Hábitos do dia agrupados por período, progresso (`x de y`, `%`), tarefas de hoje e avisos de replanejamento. |
| `list_habits` | Lista hábitos ativos/arquivados com tipo (`build`/`avoid`), frequência, período, meta, lembrete, ofensiva atual e melhor. |
| `get_habit` | Detalhes de um hábito e histórico dos últimos N dias. |
| `list_habit_icons` | Lista as 16 chaves e rótulos oficiais de ícones aceitos em `create_habit`. |
| `get_stats` | Estatísticas para 7, 15, 30, 90 ou 365 dias: taxa de conclusão, dias perfeitos, maior ofensiva, resumo semanal e estado do Monólito. |
| `list_tasks` | Lista tarefas pendentes, concluídas ou todas, com filtro por data ou intervalo. |
| `list_pomo_sessions` | Sessões de Pomodoro no intervalo + resumo (focos concluídos, tempo focado e interrompidas). |

### Escrita
| Ferramenta | Descrição |
| --- | --- |
| `create_habit` | Cria um novo hábito (nome, ícone válido, tipo construir/evitar, dias da semana, período, meta de quantidade/tempo, lembrete, descrição e `hideTitle`). |
| `check_in_habit` | Marca um hábito como feito (padrão: hoje). Respeita bloqueio de meta Pomo e completa meta de quantidade. |
| `uncheck_habit` | Desmarca um hábito (padrão: hoje). |
| `set_habit_progress` | Define o progresso absoluto (quantidade ou minutos) e atualiza a conclusão automaticamente ao cruzar a meta. |
| `add_habit_progress` | Soma (ou reduz) o progresso usando o passo padrão do hábito se `delta` não for informado. |
| `log_slip` | Registra um escorregão em um hábito "Evitar". |
| `undo_slip` | Remove um escorregão de um hábito "Evitar". |
| `create_task` | Cria tarefa usando `quick_text` (mesmo parser da captura rápida do app, ex.: `"ligar para o banco amanhã 19h 2p"`) ou campos estruturados. |
| `update_task` | Atualiza título, notas, data, hora ou pomos estimados (atualiza `updatedAt` para merge LWW). |
| `complete_task` | Marca tarefa como concluída (`done: true`, `doneAt` e `updatedAt`). |
| `reopen_task` | Reabre tarefa concluída (remove `doneAt` e atualiza `updatedAt`). |
| `delete_task` | Exclui tarefa com **tombstone** (`deleted: true`, `updatedAt`) para propagar na sincronização com o Google Tasks. |
| `replan_tasks` | Move tarefas atrasadas para hoje, amanhã ou sem data (limpando o horário ao mudar o dia) e aplica dias de graça opcionais em hábitos elegíveis perdidos ontem. |

> **Fora do escopo desta versão:** editar, arquivar ou excluir hábitos, e alterar configurações da conta.

### Exemplos de pedidos ao agente
- *"O que eu tenho para fazer hoje?"*
- *"Marque meu hábito de água como concluído."*
- *"Some 2 copos de água no meu progresso de hoje."*
- *"Crie um hábito de ler 20 minutos todo dia de manhã."*
- *"Adicione uma tarefa: ligar para o banco amanhã 19h 2p."*
- *"Replaneje minhas tarefas atrasadas para hoje."*
- *"Como está meu Monólito nos últimos 30 dias?"*

---

## 4. Privacidade e segurança

- **Títulos ocultos (`hideTitle`):** por padrão aparecem mascarados como **`"Hábito oculto"`** nas respostas do MCP. Eles continuam manipuláveis por `id`. Só são revelados se você passar `--show-hidden` ou definir `MONO_HABITS_MCP_SHOW_HIDDEN=1`.
- **Sem servidor nosso:** o MCP roda inteiramente na sua máquina e fala apenas com o Google OAuth e o Firebase/Firestore do projeto `mono-habits`.
- **Responsabilidade do agente:** depois que os dados são devolvidos ao agente de IA que você escolheu (Claude, Cursor etc.), o uso e o envio deles ao provedor do modelo são regidos pela política desse provedor.
- **Regras do Firestore:** toda gravação é validada pelas mesmas regras do app (`firestore.rules`). Um usuário nunca acessa dados de outro.

---

## 5. Solução de problemas

- **`Cliente OAuth não configurado`**: defina `MONO_HABITS_OAUTH_CLIENT_ID` (e `MONO_HABITS_OAUTH_CLIENT_SECRET`, se aplicável).
- **`Sessão Google expirada ou revogada`**: rode `mono-habits-mcp login` novamente.
- **`Google não retornou refresh_token`**: revogue o acesso anterior em <https://myaccount.google.com/permissions> e rode `login` outra vez.
- **`auth/permission-denied-on-the-service` no login**: a chave de API em uso não aceita pedidos de fora do site. Não defina `MONO_HABITS_FIREBASE_API_KEY` com a chave do site; use a padrão do pacote.
- **`client_secret is missing`**: defina `MONO_HABITS_OAUTH_CLIENT_SECRET`.
- **Erro de data/fuso**: passe o parâmetro opcional `timeZone` (ex.: `"America/Sao_Paulo"`) ou `today` (`"YYYY-MM-DD"`) nas chamadas.

---

## 6. Configuração do projeto (dono do projeto)

- **Cliente OAuth:** `mono-habits MCP (desktop)`, tipo "App para computador", no projeto Google Cloud `mono-habits`. Por ser do mesmo projeto, não precisa entrar na lista de clientes externos do Firebase Authentication.
- **Tela de consentimento:** em produção, só com os escopos básicos (`openid email profile`).
- **Chave de API:** `mono-habits MCP`, sem restrição de aplicativo e limitada às APIs Identity Toolkit, Token Service e Cloud Firestore. É pública e não dá acesso a dados sem login. Em caso de abuso de cota, apague-a no Google Cloud e publique uma nova versão com outra: o site e o app Android usam chaves próprias.
- **Pendente:** preencher `DEFAULT_OAUTH_CLIENT_SECRET` em `src/config.ts`, para o login funcionar sem variável de ambiente.
- **Publicar no npm:** `cd mcp && npm run lint && npm run build && npm test && npm publish`.
