import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../src');

/** Resolve o alias `@/` do app para `../src/` ao empacotar funções puras no bundle do MCP. */
const aliasPlugin = {
  name: 'mono-habits-alias',
  setup(build) {
    build.onResolve({ filter: /^@\// }, (args) => {
      const targetBase = path.join(srcRoot, args.path.slice(2));
      for (const candidate of [targetBase, `${targetBase}.ts`, `${targetBase}.tsx`, path.join(targetBase, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return { path: candidate };
        }
      }
      return { path: targetBase };
    });
  }
};

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(__dirname, 'src/cli.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: path.join(__dirname, 'dist/cli.js'),
  plugins: [aliasPlugin],
  packages: 'external',
  sourcemap: false,
  logLevel: 'info'
});

fs.chmodSync(path.join(__dirname, 'dist/cli.js'), 0o755);
