/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { offlineCache } from './scripts/sw-plugin';

export default defineConfig({
  plugins: [react(), offlineCache()],
  base: './',
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
