/**
 * Vite serves the web app while developing and builds it for production.
 *
 * The browser only ever talks to this server; requests to /api are passed on
 * to the backend. So the app uses plain addresses like "/api/v1/products", in
 * development and in production alike.
 */
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: { '/api': process.env.API_URL ?? 'http://localhost:4000' },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    // Typing key by key is slow on a busy computer.
    testTimeout: 15_000,
  },
});
