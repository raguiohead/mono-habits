import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createLiveFirestoreStore, type MonoHabitsStore } from './store.js';
import { registerAllTools } from './tools.js';

export const SERVER_NAME = 'mono-habits-mcp';
export const SERVER_VERSION = '1.0.0';

export interface CreateServerOptions {
  store: MonoHabitsStore;
  showHidden?: boolean;
  clock?: () => Date;
}

export function createMonoHabitsServer(options: CreateServerOptions): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION
  });

  registerAllTools(server, {
    store: options.store,
    showHidden: Boolean(options.showHidden),
    clock: options.clock
  });

  return server;
}

export async function startStdioServer(options?: { showHidden?: boolean }): Promise<void> {
  const server = createMonoHabitsServer({
    store: createLiveFirestoreStore(),
    showHidden: Boolean(options?.showHidden)
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
