#!/usr/bin/env node
import { getCredentialsPath, getOAuthClientConfig, shouldShowHidden } from './config.js';
import { deleteCredentials, loadCredentials, saveCredentials } from './credentials.js';
import { ensureAuthenticated, getFirebaseHandles, signInFirebaseWithGoogleIdToken } from './firebaseClient.js';
import { runLoopbackOAuthLogin } from './oauth.js';
import { startStdioServer } from './server.js';

function printHelp(): void {
  console.error(
    [
      'mono-habits-mcp — Servidor MCP local para o MONO // HABITS',
      '',
      'Uso:',
      '  mono-habits-mcp                Inicia o servidor MCP via stdio',
      '  mono-habits-mcp --show-hidden  Exibe títulos de hábitos marcados como ocultos',
      '  mono-habits-mcp login          Conecta sua conta Google via navegador',
      '  mono-habits-mcp logout         Remove as credenciais locais',
      '  mono-habits-mcp whoami         Mostra a conta conectada atualmente',
      '  mono-habits-mcp help           Mostra esta ajuda'
    ].join('\n')
  );
}

async function handleLogin(): Promise<void> {
  const oauthConfig = getOAuthClientConfig();
  console.error('Abrindo o navegador para entrar com sua conta Google...');

  const tokens = await runLoopbackOAuthLogin({
    clientId: oauthConfig.clientId,
    clientSecret: oauthConfig.clientSecret,
    onAuthUrl(url) {
      console.error(`Se o navegador não abrir automaticamente, acesse:\n${url}\n`);
    }
  });

  if (!tokens.refresh_token) {
    throw new Error(
      'Google não retornou refresh_token. Remova o acesso anterior em https://myaccount.google.com/permissions e tente novamente.'
    );
  }
  if (!tokens.id_token) {
    throw new Error('Google não retornou id_token. Verifique os escopos OAuth configurados.');
  }

  const handles = getFirebaseHandles();
  const user = await signInFirebaseWithGoogleIdToken(handles.auth, tokens.id_token);

  const credsPath = getCredentialsPath();
  saveCredentials(
    {
      refreshToken: tokens.refresh_token,
      email: user.email ?? undefined,
      uid: user.uid,
      updatedAt: Date.now()
    },
    credsPath
  );

  console.error(`Conectado como ${user.email ?? user.uid}. Credenciais salvas em ${credsPath} (permissão 0600).`);
}

function handleLogout(): void {
  const credsPath = getCredentialsPath();
  const removed = deleteCredentials(credsPath);
  if (removed) {
    console.error(`Credenciais removidas de ${credsPath}.`);
  } else {
    console.error('Nenhuma credencial local encontrada.');
  }
}

async function handleWhoami(): Promise<void> {
  const credsPath = getCredentialsPath();
  const stored = loadCredentials(credsPath);
  if (!stored) {
    console.error('Nenhuma conta conectada. Execute "mono-habits-mcp login".');
    process.exitCode = 1;
    return;
  }

  const ctx = await ensureAuthenticated({ credentialsPath: credsPath });
  console.log(
    JSON.stringify(
      {
        uid: ctx.uid,
        email: ctx.email ?? stored.email ?? null,
        credentialsPath: credsPath
      },
      null,
      2
    )
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args.find((a) => !a.startsWith('-'));

  if (args.includes('--help') || args.includes('-h') || command === 'help') {
    printHelp();
    return;
  }

  if (command === 'login') {
    await handleLogin();
    return;
  }
  if (command === 'logout') {
    handleLogout();
    return;
  }
  if (command === 'whoami') {
    await handleWhoami();
    return;
  }
  if (command) {
    console.error(`Comando desconhecido: "${command}".`);
    printHelp();
    process.exitCode = 1;
    return;
  }

  await startStdioServer({ showHidden: shouldShowHidden(args) });
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[mono-habits-mcp] Erro: ${message}`);
  process.exit(1);
});
