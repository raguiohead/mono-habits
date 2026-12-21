# mono-habits-mcp

Servidor **MCP local (stdio)** para conectar o seu agente de IA (Claude Code, Claude Desktop, Cursor etc.) ao **MONO // HABITS**, lendo e gerenciando os **seus próprios** hábitos e tarefas com a sua própria conta Google.

- Sem servidor intermediário e sem Cloud Functions.
- Sem Firebase Admin SDK ou chaves de serviço: cada pessoa entra com a própria conta Google e todas as leituras/escritas passam pelas regras reais do Firestore (`firestore.rules`).
- Sem telemetria, sem logs de tokens.

---

## Requisitos

- **Node.js 20 ou superior**
- Conta Google conectada ao **MONO // HABITS** (os dados ficam sincronizados na nuvem)
- Variável de ambiente `MONO_HABITS_OAUTH_CLIENT_ID` (e `MONO_HABITS_OAUTH_CLIENT_SECRET`, se exigida pelo cliente OAuth) enquanto o client ID padrão do projeto ainda não estiver embutido no pacote.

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
- **`INVALID_IDP_RESPONSE` no login**: o Client ID do cliente OAuth desktop precisa estar na lista de clientes autorizados do provedor Google no Firebase Authentication (veja os passos manuais abaixo).
- **Erro de data/fuso**: passe o parâmetro opcional `timeZone` (ex.: `"America/Sao_Paulo"`) ou `today` (`"YYYY-MM-DD"`) nas chamadas.

---

## 6. Passos manuais do dono do projeto (Google Cloud / Firebase / npm)

Para que qualquer usuário consiga rodar `npx -y mono-habits-mcp login` sem configurar variáveis OAuth:

1. **Criar cliente OAuth "Aplicativo para computador" no Google Cloud Console** (projeto `mono-habits`, número `423856759350`):
   - Acesse **APIs e Serviços > Credenciais > Criar credenciais > ID do cliente OAuth**.
   - Tipo: **Aplicativo para computador** (Desktop app).
   - Nome sugerido: `MONO // HABITS MCP`.
   - Guarde o **Client ID** e o **Client secret** (em apps desktop o secret não é confidencial; o fluxo usa PKCE).
2. **Autorizar esse Client ID no Firebase Authentication**:
   - No **Firebase Console > Authentication > Sign-in method > Google**.
   - Na seção **Configuração do SDK da Web / Lista de permissões de IDs do cliente de projetos externos (Whitelist client IDs)**, adicione o **Client ID** criado acima e salve.
   - *(Sem isso, o Firebase rejeita o `id_token` com `INVALID_IDP_RESPONSE` mesmo sendo do mesmo projeto Cloud.)*
3. **Tela de consentimento OAuth fora do modo "Teste"**:
   - Em **APIs e Serviços > Tela de permissão OAuth**, publique o app (**Em produção**).
   - Em modo "Teste", apenas 100 usuários pré-cadastrados conseguem entrar e **o refresh token expira a cada 7 dias**.
   - Como o MCP usa apenas os escopos básicos (`openid email profile`), não há escopos sensíveis/restritos.
4. **Embutir as constantes padrão em `mcp/src/config.ts`** (opcional, para evitar que usuários precisem setar env vars):
   - Preencha `DEFAULT_OAUTH_CLIENT_ID` e `DEFAULT_OAUTH_CLIENT_SECRET`.
5. **Publicar no npm** (quando pronto):
   - `cd mcp && npm run lint && npm run build && npm test && npm publish` (nome `mono-habits-mcp` verificado como disponível).
