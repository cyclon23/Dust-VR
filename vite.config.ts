import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@core': path.resolve(__dirname, 'src/core'),
      '@input': path.resolve(__dirname, 'src/input'),
      '@world': path.resolve(__dirname, 'src/world'),
      '@entities': path.resolve(__dirname, 'src/entities'),
      '@audio': path.resolve(__dirname, 'src/audio'),
      '@ui': path.resolve(__dirname, 'src/ui'),
    },
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
});
