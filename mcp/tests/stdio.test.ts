import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.resolve(__dirname, '../dist/cli.js');

describe('MCP server via stdio (binário compilado)', () => {
  it('inicia via stdio, lista as 20 ferramentas e executa list_habit_icons', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliPath],
      env: {
        ...process.env,
        MONO_HABITS_MCP_CONFIG_DIR: '/tmp/mono-habits-mcp-nonexistent-stdio-test'
      }
    });

    const client = new Client({ name: 'stdio-smoke-test', version: '1.0.0' });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.length).toBe(20);

      const iconsRes = await client.callTool({ name: 'list_habit_icons', arguments: {} });
      const content = iconsRes.content as Array<{ type: string; text: string }>;
      const parsed = JSON.parse(content[0].text) as { icons: Array<{ key: string }> };
      expect(parsed.icons.length).toBe(16);
      expect(parsed.icons.some((i) => i.key === 'droplets')).toBe(true);
    } finally {
      await client.close();
    }
  });
});
