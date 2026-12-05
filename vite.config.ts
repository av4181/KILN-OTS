import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5174, open: true },
  build: { target: 'es2022', rollupOptions: { input: { main: 'index.html', monitor: 'monitor.html' } } },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 120000 },
} as never);
