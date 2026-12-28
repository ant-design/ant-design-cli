import { defineConfig } from 'tsup';
import { readFileSync, writeFileSync } from 'node:fs';
import { API, formatDiagnostics } from 'typescript/sync';

const { version } = JSON.parse(readFileSync('package.json', 'utf-8'));

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  outDir: 'dist',
  clean: true,
  splitting: false,
  sourcemap: false,
  // tsup's declaration plugin depends on the pre-7 TypeScript compiler API.
  async onSuccess() {
    const api = new API();
    try {
      const { outputText, diagnostics } = api.transpileDeclarationFromFile('src/index.ts', { reportDiagnostics: true });
      if (diagnostics?.length) throw new Error(formatDiagnostics(diagnostics, api));
      writeFileSync('dist/index.d.ts', outputText);
    } finally {
      api.close();
    }
  },
  banner: {
    js: [
      '#!/usr/bin/env node',
      'import { createRequire } from "node:module";',
      'const require = createRequire(import.meta.url);',
    ].join('\n'),
  },
  define: {
    __CLI_VERSION__: JSON.stringify(version),
  },
  noExternal: ['commander', '@modelcontextprotocol/sdk'],
});
