/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { offlineCache } from './scripts/sw-plugin';

// `vite build --mode desktop` (npm run build:desktop) makes the copy that goes inside the Windows app
export default defineConfig(({ mode }) => ({
  plugins: [react(), offlineCache()],
  base: './',
  define: mode === 'desktop' ? { 'import.meta.env.VITE_DESKTOP': JSON.stringify('1') } : {},
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
}));
