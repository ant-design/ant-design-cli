import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf-8'));

export default defineConfig({
  define: {
    __CLI_VERSION__: JSON.stringify(version),
  },
  test: {
    setupFiles: ['./src/__tests__/setup-store.ts'],
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      exclude: ['**/*.snap'],
      reporter: ['text', 'clover', 'json'],
    },
  },
});
