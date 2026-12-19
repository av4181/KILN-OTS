import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5174, open: true },
  build: { target: 'es2022', sourcemap: true, rollupOptions: { input: { main: 'index.html', monitor: 'monitor.html' } } },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 120000 },
});
