import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, host: true },
  // three.js が 600kB ほどあるため
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
